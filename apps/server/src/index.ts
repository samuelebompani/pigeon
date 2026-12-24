import { config } from './config';
import { pool } from './db';
import { startServer } from './server';

// A forgotten rejection in some background job must not take everybody's chats down.
process.on('unhandledRejection', (reason) => console.error('[pigeon] unhandled rejection:', reason));
// Postgres restarting drops idle connections; the pool opens new ones on the next query.
pool.on('error', (err) => console.warn('[pigeon] database connection lost:', err.message));

startServer()
  .then((server) => {
    console.log(`[pigeon] API + WebSocket listening on http://${config.host}:${server.port}`);
    const shutdown = () => {
      setTimeout(() => process.exit(0), 3000).unref();
      void server.close().then(() => pool.end()).finally(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err) => {
    console.error('[pigeon] failed to start:', err);
    process.exit(1);
  });
