// One authenticated WebSocket that comes back by itself. No React and no globals, so tests can drive it.
import { fullEvent } from './compat';
import type { ClientEvent, ServerEvent, ServerEventV2 } from '@pigeon/shared';
import type { RefreshResult } from './http';

export type RealtimeEvent = ServerEvent | ServerEventV2 | { type: 'ws:connected' } | { type: 'ws:disconnected' }
  /** Local: a message is waiting and this device could not save it. */
  | { type: 'outbox:unsaved' };

export type RealtimeDeps = {
  url: string;
  getToken: () => string | null;
  refresh: () => Promise<RefreshResult>;
  onEvent: (event: RealtimeEvent) => void;
  createSocket?: (url: string) => WebSocket;
  random?: () => number;
  now?: () => number;
};

const PING_MS = 25_000;
/** No frame for this long means the connection is dead even if nobody told us. */
const SILENCE_MS = 60_000;
const CONNECT_TIMEOUT_MS = 12_000;

/** Expiry of a JWT in ms, or null when it cannot be read. */
export function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload)) as { exp?: number };
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function backoffDelay(failures: number, random: number): number {
  const ceiling = Math.min(30_000, 600 * 2 ** Math.min(failures, 6));
  return Math.round(ceiling * (0.5 + random / 2));
}

export function createRealtime(deps: RealtimeDeps) {
  const now = deps.now ?? Date.now;
  let socket: WebSocket | null = null;
  let running = false;
  let connected = false;
  let failures = 0;
  /** Bumped by every stop or reconnect, so a slow connect in flight can tell it is outdated. */
  let generation = 0;
  let lastFrame = 0;
  let active = true;
  let focusChat: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** In the background on a phone: no socket until the app is back. */
  let suspended = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const focus = () => (active ? focusChat : null);

  function send(event: ClientEvent): boolean {
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  function clearRetry() {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  }

  function drop() {
    generation += 1;
    const old = socket;
    socket = null;
    if (old) {
      old.onopen = old.onmessage = old.onerror = old.onclose = null;
      // React Native on Android cannot close a socket that is still connecting: it would open later and stay.
      if (old.readyState === 0) old.onopen = () => old.close();
      try {
        old.close();
      } catch {
        // already closed
      }
    }
    if (connected) {
      connected = false;
      deps.onEvent({ type: 'ws:disconnected' });
    }
  }

  function retryLater() {
    if (!running || suspended || retryTimer) return;
    failures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, backoffDelay(failures, (deps.random ?? Math.random)()));
  }

  async function connect(): Promise<void> {
    if (!running || suspended || socket) return;
    clearRetry();
    const mine = ++generation;
    let token = deps.getToken();
    if (!token) return;
    const expiry = tokenExpiry(token);
    // Refresh only when needed. Every fourth failure asks anyway, in case the session was revoked.
    if ((expiry !== null && expiry < now() + 5000) || (failures > 0 && failures % 4 === 0)) {
      const outcome = await deps.refresh().catch((): RefreshResult => 'offline');
      if (mine !== generation || !running) return;
      if (outcome === 'expired') return;
      if (outcome === 'offline') {
        retryLater();
        return;
      }
      token = deps.getToken();
      if (!token) return;
    }
    let next: WebSocket;
    try {
      const url = `${deps.url}?token=${encodeURIComponent(token)}&client=2`;
      next = deps.createSocket ? deps.createSocket(url) : new WebSocket(url);
    } catch {
      retryLater();
      return;
    }
    socket = next;
    const lost = () => {
      if (socket !== next) return;
      clearTimeout(slow);
      drop();
      retryLater();
    };
    const slow = setTimeout(lost, CONNECT_TIMEOUT_MS);
    next.onopen = () => {
      clearTimeout(slow);
      if (socket !== next) return;
      failures = 0;
      connected = true;
      lastFrame = now();
      send({ type: 'focus', chatId: focus() });
      deps.onEvent({ type: 'ws:connected' });
    };
    next.onmessage = (message) => {
      lastFrame = now();
      let event: RealtimeEvent;
      try {
        event = fullEvent(JSON.parse(String(message.data)) as RealtimeEvent);
      } catch {
        return;
      }
      if (event && typeof event === 'object' && event.type) deps.onEvent(event);
    };
    next.onerror = lost;
    next.onclose = lost;
  }

  /** Tries now instead of waiting: the app came back or the network did. */
  function nudge() {
    if (!running || suspended) return;
    if (socket && connected && now() - lastFrame > SILENCE_MS) drop();
    if (socket) {
      send({ type: 'ping' });
      return;
    }
    failures = 0;
    clearRetry();
    void connect();
  }

  return {
    start() {
      if (running) return;
      running = true;
      failures = 0;
      pingTimer = setInterval(() => {
        if (!connected) return;
        if (now() - lastFrame > SILENCE_MS) {
          drop();
          retryLater();
        } else send({ type: 'ping' });
      }, PING_MS);
      void connect();
    },
    stop() {
      running = false;
      clearRetry();
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = null;
      drop();
    },
    /**
     * `suspend` closes the socket in the background (phones only), so push takes over and nobody looks online.
     * At once and without a timer: Android stops JavaScript timers as soon as the app is hidden.
     */
    setActive(next: boolean, suspend: boolean) {
      const changed = active !== next;
      active = next;
      suspended = !next && suspend;
      if (changed) send({ type: 'focus', chatId: focus() });
      if (next) {
        nudge();
      } else if (suspend) {
        clearRetry();
        drop();
      }
    },
    setFocus(chatId: number | null) {
      focusChat = chatId;
      send({ type: 'focus', chatId: focus() });
    },
    getFocus: () => focusChat,
    getActiveFocus: focus,
    isConnected: () => connected,
    nudge,
    send,
  };
}

export type Realtime = ReturnType<typeof createRealtime>;
