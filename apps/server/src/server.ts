import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { WebSocketServer, type WebSocket } from 'ws';
import { findUserById, sessionIsActive, verifyAccessToken } from './auth';
import { isV2Client } from './client-version';
import { config } from './config';
import { exec, initDb } from './db';
import { emitPresence } from './events';
import { cleanPartialUploads } from './media';
import { runServerSample, SAMPLE_MS } from './monitor';
import { runExpiryTick, runMaintenance, runPigeonSpeakTick } from './pigeon-service';
import { runPostcardTick } from './postcards';
import { addConnection, isOnline, setPresenceListener } from './realtime';
import { api } from './routes';

/** A 64 MB video on a slow phone connection needs more than Node's default five minutes. */
const REQUEST_TIMEOUT_MS = 20 * 60_000;
/** Phones reconnect all the time: only tell others after somebody has really been away. */
const OFFLINE_DELAY_MS = 5000;

const TICKS: Array<[label: string, everyMs: number, run: () => Promise<void>]> = [
  ['speak tick', Number(process.env.PIGEON_TICK_MS ?? '20000'), () => runPigeonSpeakTick()],
  ['expiry tick', 10_000, () => runExpiryTick()],
  ['postcard tick', 10_000, () => runPostcardTick()],
  ['server sample', SAMPLE_MS, () => runServerSample()],
  ['maintenance', 3600_000, () => runMaintenance()],
];

function trackPresence(): () => void {
  const leaving = new Map<number, NodeJS.Timeout>();
  const report = (userId: number, online: boolean) =>
    emitPresence(userId, online).catch((err) => console.warn('[pigeon] presence:', (err as Error).message));
  setPresenceListener((userId, online) => {
    if (online) {
      const pending = leaving.get(userId);
      clearTimeout(pending);
      leaving.delete(userId);
      if (!pending) void report(userId, true); // otherwise nobody was told they left
      return;
    }
    leaving.set(userId, setTimeout(() => {
      leaving.delete(userId);
      if (isOnline(userId)) return;
      exec('UPDATE users SET last_seen_at = NOW() WHERE id = $1 AND show_last_seen', [userId]).catch(() => undefined);
      void report(userId, false);
    }, OFFLINE_DELAY_MS));
  });
  return () => leaving.forEach((timer) => clearTimeout(timer));
}

export type RunningServer = { port: number; close: () => Promise<void> };

/** Migrates the database, then serves the API, the WebSocket and the background jobs. */
export async function startServer(opts: { port?: number; host?: string; ticks?: boolean } = {}): Promise<RunningServer> {
  await initDb();
  await cleanPartialUploads();

  const server = await new Promise<http.Server>((resolve) => {
    const instance = serve({
      fetch: api.fetch,
      port: opts.port ?? config.port,
      hostname: opts.host ?? config.host,
      serverOptions: { requestTimeout: REQUEST_TIMEOUT_MS },
    }, () => resolve(instance as unknown as http.Server));
  });

  // --- WebSocket upgrades at /ws?token=<accessToken>&client=2 ---
  // Clients only send pings and focus changes: anything bigger is not one of ours.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const refuse = () => socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== '/ws') {
          socket.destroy();
          return;
        }
        const token = url.searchParams.get('token');
        const payload = token ? verifyAccessToken(token) : null;
        const user = payload ? await findUserById(payload.sub) : null;
        if (!payload || !user || user.session_epoch !== payload.epoch) return refuse();
        if (payload.sid !== undefined && !(await sessionIsActive(user.id, payload.sid))) return refuse();
        wss.handleUpgrade(req, socket, head, (ws) => {
          alive.add(ws);
          ws.on('pong', () => alive.add(ws));
          addConnection(ws, user.id, payload.sid ?? null, { v2: isV2Client(url.searchParams.get('client')), locale: user.locale });
        });
      } catch {
        socket.destroy();
      }
    })();
  });

  // Heartbeat: terminate sockets that stopped answering pings.
  const alive = new WeakSet<WebSocket>();
  const timers = [setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, 30_000)];

  const stopPresence = trackPresence();
  if (opts.ticks !== false) {
    for (const [label, everyMs, run] of TICKS) {
      let running = false; // a slow run must not pile up on itself
      timers.push(setInterval(() => {
        if (running) return;
        running = true;
        run()
          .catch((err) => console.warn(`[pigeon] ${label}:`, (err as Error).message))
          .finally(() => { running = false; });
      }, everyMs));
    }
  }

  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      timers.forEach((timer) => clearInterval(timer));
      setPresenceListener(() => undefined);
      stopPresence();
      for (const ws of wss.clients) ws.close(1001, 'server restarting');
      wss.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
    },
  };
}
