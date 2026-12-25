import type { WebSocket } from 'ws';
import type { ClientEvent, ServerEvent, ServerEventV2 } from '@pigeon/shared';
import { legacyPayload } from './client-version';

export type AnyEvent = ServerEvent | ServerEventV2;

export type Conn = {
  ws: WebSocket;
  userId: number;
  sessionId: number | null;
  focusChatId: number | null;
  v2: boolean;
  locale: string;
};

/** Live connections by user, so a message only touches the people it is for. */
const connsByUser = new Map<number, Set<Conn>>();

// Sessions seen using the v2 HTTP API: covers a v2 app that connects without ?client=2.
const v2Sessions = new Set<number>();
export function markV2Session(sessionId: number | null): void {
  if (sessionId !== null) v2Sessions.add(sessionId);
}

const V1_EVENTS = new Set<AnyEvent['type']>([
  'hello', 'message:new', 'message:updated', 'message:removed', 'typing', 'chat:read', 'chat:updated',
  'chat:pinned', 'chat:disappearing', 'pigeon:updated', 'pong',
]);

function isV2(conn: Conn): boolean {
  return conn.v2 || (conn.sessionId !== null && v2Sessions.has(conn.sessionId));
}

type PresenceListener = (userId: number, online: boolean) => void;
let onPresence: PresenceListener = () => undefined;
export function setPresenceListener(listener: PresenceListener): void {
  onPresence = listener;
}

export function addConnection(
  ws: WebSocket,
  userId: number,
  sessionId: number | null = null,
  opts: { v2?: boolean; locale?: string } = {},
): Conn {
  const conn: Conn = { ws, userId, sessionId, focusChatId: null, v2: opts.v2 ?? false, locale: opts.locale ?? 'it' };
  const existing = connsByUser.get(userId);
  if (existing) existing.add(conn);
  else connsByUser.set(userId, new Set([conn]));
  ws.on('close', () => dropConnection(conn));
  ws.on('error', () => dropConnection(conn));
  ws.on('message', (raw) => handleClientMessage(conn, raw.toString()));
  send(conn, { type: 'hello', userId, now: Date.now() });
  if (!existing) onPresence(userId, true);
  return conn;
}

function dropConnection(conn: Conn): void {
  const set = connsByUser.get(conn.userId);
  if (!set?.delete(conn) || set.size > 0) return;
  connsByUser.delete(conn.userId);
  onPresence(conn.userId, false);
}

const MAX_WAITING_BYTES = 1024 * 1024;

function sendRaw(conn: Conn, data: string): void {
  if (conn.ws.readyState !== 1) return;
  // It does not read, and what waits for it would fill the memory. The app reconnects and asks for what it missed.
  if (conn.ws.bufferedAmount > MAX_WAITING_BYTES) return conn.ws.terminate();
  try {
    conn.ws.send(data);
  } catch {
    // socket is going away; the close handler cleans it up
  }
}

function send(conn: Conn, event: AnyEvent): void {
  sendRaw(conn, JSON.stringify(event));
}

function handleClientMessage(conn: Conn, raw: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object') return;
  const msg = parsed as ClientEvent;
  if (msg.type === 'ping') {
    send(conn, { type: 'pong' });
  } else if (msg.type === 'focus') {
    conn.focusChatId = typeof msg.chatId === 'number' ? msg.chatId : null;
  }
}

type SendOptions = {
  /** For anything about a group: v1 apps cannot open one. */
  v2Only?: boolean;
};

function deliver(conns: Iterable<Conn>, event: AnyEvent, opts: SendOptions): void {
  let encoded: string | null = null;
  for (const conn of conns) {
    if (isV2(conn)) {
      encoded ??= JSON.stringify(event);
      sendRaw(conn, encoded);
    } else if (!opts.v2Only && V1_EVENTS.has(event.type)) {
      send(conn, legacyPayload(event, conn.locale));
    }
  }
}

export function sendToUser(userId: number, event: AnyEvent, opts: SendOptions = {}): void {
  const conns = connsByUser.get(userId);
  if (conns) deliver(conns, event, opts);
}

export function sendToUsers(userIds: number[], event: AnyEvent, opts: SendOptions = {}): void {
  deliver([...new Set(userIds)].flatMap((id) => [...(connsByUser.get(id) ?? [])]), event, opts);
}

/** Only the connections opened with this session (secret chats belong to one device). */
export function sendToSession(userId: number, sessionId: number, event: ServerEvent | ServerEventV2): void {
  deliver([...(connsByUser.get(userId) ?? [])].filter((conn) => conn.sessionId === sessionId), event, {});
}

/** True when the user has the given chat open in the foreground on some device. */
export function isUserFocusedOn(userId: number, chatId: number): boolean {
  return [...(connsByUser.get(userId) ?? [])].some((conn) => conn.focusChatId === chatId);
}

function closeConnections(userId: number, match: (conn: Conn) => boolean): void {
  for (const conn of [...(connsByUser.get(userId) ?? [])]) {
    if (!match(conn)) continue;
    dropConnection(conn);
    try {
      conn.ws.close(4001, 'session revoked');
    } catch {
      // ignore
    }
  }
}

/** Closes every live socket of a user (e.g. after password change or account deletion). */
export function disconnectUser(userId: number): void {
  closeConnections(userId, () => true);
}

/** Closes the live sockets opened with a specific session token. */
export function disconnectSession(userId: number, sessionId: number): void {
  v2Sessions.delete(sessionId);
  closeConnections(userId, (conn) => conn.sessionId === sessionId);
}

/** "Sign out other devices": keeps only the caller's sockets, dropping also those of old tokens without a session. */
export function disconnectOtherSessions(userId: number, keepSessionId: number): void {
  closeConnections(userId, (conn) => conn.sessionId !== keepSessionId);
}

export function isOnline(userId: number): boolean {
  return connsByUser.has(userId);
}

export function onlineUserIds(): Set<number> {
  return new Set(connsByUser.keys());
}
