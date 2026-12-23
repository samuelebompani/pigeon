import type http from 'node:http';
import { serve } from '@hono/node-server';
import { WebSocketServer, type WebSocket } from 'ws';
import { config } from './config';
import { initDb, pool } from './db';
import { api } from './routes';
import { addConnection } from './realtime';
import { findUserById, sessionIsActive, verifyAccessToken } from './auth';
import { runExpiryTick, runMaintenance, runPigeonSpeakTick } from './pigeon-service';

async function main() {
  await initDb();

  const server = serve(
    { fetch: api.fetch, port: config.port, hostname: config.host },
    (info) => {
      console.log(`[pigeon] API + WebSocket listening on http://${config.host}:${info.port}`);
    },
  ) as unknown as http.Server;

  // --- WebSocket upgrades at /ws?token=<accessToken> ---
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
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
        if (!payload || !user || user.session_epoch !== payload.epoch) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        if (payload.sid !== undefined && !(await sessionIsActive(user.id, payload.sid))) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => addConnection(ws, user.id, payload.sid ?? null));
      } catch {
        socket.destroy();
      }
    })();
  });

  // Heartbeat: terminate sockets that stopped answering pings.
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on('connection', (ws) => alive.set(ws, true));
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.once('pong', () => alive.set(ws, true));
      ws.ping();
    }
  }, 30_000);

  // --- Background ticks ---
  const tickMs = Number(process.env.PIGEON_TICK_MS ?? '20000');
  const speakTimer = setInterval(() => {
    runPigeonSpeakTick().catch((err) => console.warn('[pigeon] speak tick:', (err as Error).message));
  }, tickMs);
  const expiryTimer = setInterval(() => {
    runExpiryTick().catch((err) => console.warn('[pigeon] expiry tick:', (err as Error).message));
  }, 10_000);
  const maintenanceTimer = setInterval(() => {
    runMaintenance().catch((err) => console.warn('[pigeon] maintenance:', (err as Error).message));
  }, 3600_000);

  const shutdown = () => {
    clearInterval(heartbeat);
    clearInterval(speakTimer);
    clearInterval(expiryTimer);
    clearInterval(maintenanceTimer);
    for (const ws of wss.clients) ws.close();
    wss.close();
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[pigeon] failed to start:', err);
  process.exit(1);
});
