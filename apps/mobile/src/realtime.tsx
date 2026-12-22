import React, { useEffect, useRef } from 'react';
import type { ClientEvent, ServerEvent } from '@pigeon/shared';
import { WS_URL } from './config';
import { useAuth } from './auth';
import { refreshSession } from './api';

export type AppEvent =
  | ServerEvent
  | { type: 'ws:connected' }
  | { type: 'ws:disconnected' };

type Listener = (event: AppEvent) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let focusChatId: number | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;

export function subscribeRealtime(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitLocalEvent(event: AppEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch (err) {
      console.warn('[realtime] listener failed', err);
    }
  }
}

export function sendRealtime(event: ClientEvent): void {
  if (socket && socket.readyState === 1) {
    socket.send(JSON.stringify(event));
  }
}

export function setFocusChat(chatId: number | null): void {
  focusChatId = chatId;
  sendRealtime({ type: 'focus', chatId });
}

export function getFocusChatId(): number | null {
  return focusChatId;
}

/** Keeps a single authenticated WebSocket alive with exponential backoff. */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const token = session?.accessToken ?? null;

  useEffect(() => {
    if (!token) {
      socket = null;
      return;
    }
    let disposed = false;
    let retries = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let current: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      current = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
      socket = current;
      current.onopen = () => {
        retries = 0;
        sendRealtime({ type: 'focus', chatId: focusChatId });
        emitLocalEvent({ type: 'ws:connected' });
      };
      current.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as ServerEvent;
          emitLocalEvent(parsed);
        } catch {
          // ignore malformed frames
        }
      };
      current.onerror = () => {
        try {
          current?.close();
        } catch {
          // ignore
        }
      };
      current.onclose = () => {
        if (socket === current) socket = null;
        emitLocalEvent({ type: 'ws:disconnected' });
        if (disposed) return;
        retries += 1;
        const delay = Math.min(15000, 800 * 2 ** Math.min(retries, 4));
        reconnectTimer = setTimeout(async () => {
          // After a failed reconnect, try refreshing the token (it may have expired).
          if (retries >= 2) await refreshSession().catch(() => false);
          connect();
        }, delay);
      };
    };

    connect();
    pingTimer = setInterval(() => {
      sendRealtime({ type: 'ping' });
    }, 25000);

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (current) {
        current.onclose = null;
        current.onerror = null;
        try {
          current.close();
        } catch {
          // ignore
        }
      }
      if (socket === current) socket = null;
    };
  }, [token]);

  return <>{children}</>;
}

/** Subscribe a component to realtime events without re-subscribing on every render. */
export function useRealtime(handler: Listener): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribeRealtime((event) => ref.current(event)), []);
}
