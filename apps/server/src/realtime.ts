import type { WebSocket } from 'ws';
import type { ClientEvent, ServerEvent } from '@pigeon/shared';

export type Conn = {
  ws: WebSocket;
  userId: number;
  sessionId: number | null;
  focusChatId: number | null;
};

const conns = new Set<Conn>();

export function addConnection(ws: WebSocket, userId: number, sessionId: number | null = null): Conn {
  const conn: Conn = { ws, userId, sessionId, focusChatId: null };
  conns.add(conn);
  ws.on('close', () => conns.delete(conn));
  ws.on('error', () => conns.delete(conn));
  ws.on('message', (raw) => handleClientMessage(conn, raw.toString()));
  send(conn, { type: 'hello', userId });
  return conn;
}

function send(conn: Conn, event: ServerEvent): void {
  if (conn.ws.readyState !== 1) return;
  try {
    conn.ws.send(JSON.stringify(event));
  } catch {
    // socket is going away; the close handler cleans it up
  }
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

export function sendToUser(userId: number, event: ServerEvent): void {
  for (const conn of conns) {
    if (conn.userId === userId) send(conn, event);
  }
}

export function sendToUsers(userIds: number[], event: ServerEvent): void {
  const targets = new Set(userIds);
  for (const conn of conns) {
    if (targets.has(conn.userId)) send(conn, event);
  }
}

/** True when the user has the given chat open in the foreground on some device. */
export function isUserFocusedOn(userId: number, chatId: number): boolean {
  for (const conn of conns) {
    if (conn.userId === userId && conn.focusChatId === chatId) return true;
  }
  return false;
}

/** Closes every live socket of a user (e.g. after password change or account deletion). */
export function disconnectUser(userId: number): void {
  for (const conn of [...conns]) {
    if (conn.userId !== userId) continue;
    conns.delete(conn);
    try {
      conn.ws.close(4001, 'session revoked');
    } catch {
      // ignore
    }
  }
}

/** Closes the live sockets opened with a specific session token. */
export function disconnectSession(userId: number, sessionId: number): void {
  for (const conn of [...conns]) {
    if (conn.userId !== userId || conn.sessionId !== sessionId) continue;
    conns.delete(conn);
    try {
      conn.ws.close(4001, 'session revoked');
    } catch {
      // ignore
    }
  }
}

export function onlineUserIds(): Set<number> {
  const ids = new Set<number>();
  for (const conn of conns) ids.add(conn.userId);
  return ids;
}
