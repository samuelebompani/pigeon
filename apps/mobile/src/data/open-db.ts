import { resilientDb, type LocalDb } from './local-db';

const NAME = 'pigeon-cache.db';

/**
 * Only a file that SQLite itself calls damaged may be deleted: 11 is "malformed", 26 is "not a database".
 * A full disk (13), a locked file (5) or a file that does not open may work again later.
 * expo-sqlite writes "Error code 11: ..." on Android and iOS, sometimes after its own words.
 */
export function isCorrupt(error: unknown): boolean {
  const code = /error code (\d+)/i.exec(String((error as Error)?.message ?? error))?.[1];
  return code !== undefined && [11, 26].includes(Number(code) & 0xff);
}

async function openSqlite(): Promise<LocalDb> {
  // Loaded on demand: a binary without the module falls back to memory instead of crashing.
  const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
  // FULL: a commit returns only once it is on disk. save() promises that, and secret chats depend on it.
  const connect = async () => {
    const handle = await SQLite.openDatabaseAsync(NAME);
    try {
      await handle.execAsync('PRAGMA busy_timeout = 3000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);');
      // Damage can hide until the first read.
      await handle.getFirstAsync('SELECT v FROM kv WHERE k = ?', ['owner']);
    } catch (err) {
      // An open database cannot be deleted, so without this a damaged file would stay forever.
      await handle.closeAsync().catch(() => undefined);
      throw err;
    }
    return handle;
  };
  let handle: Awaited<ReturnType<typeof connect>>;
  try {
    handle = await connect();
  } catch (err) {
    if (!isCorrupt(err)) throw err;
    // Nothing in a damaged file can be trusted any more.
    await SQLite.deleteDatabaseAsync(NAME).catch(() => undefined);
    handle = await connect();
  }

  // One statement at a time: overlapping prepared statements are a known way to crash on Android.
  let tail: Promise<unknown> = Promise.resolve();
  const queued = <T>(run: () => Promise<T>): Promise<T> => {
    const next = tail.then(run, run);
    tail = next.catch(() => undefined);
    return next;
  };

  const get = <T>(key: string) => queued(async () => {
    const row = await handle.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', [key]);
    return row ? (JSON.parse(row.v) as T) : null;
  });
  return {
    get,
    read: async <T>(key: string) => ({ read: true, value: await get<T>(key) }),
    set: (key, value) => queued(async () => {
      await handle.runAsync('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [key, JSON.stringify(value)]);
    }),
    save: (key, value) => queued(async () => {
      await handle.runAsync('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [key, JSON.stringify(value)]);
      return true;
    }),
    remove: (key) => queued(async () => {
      await handle.runAsync('DELETE FROM kv WHERE k = ?', [key]);
    }),
    entries: <T>(prefix: string) => queued(async () => {
      const rows = await handle.getAllAsync<{ k: string; v: string }>(
        'SELECT k, v FROM kv WHERE substr(k, 1, ?) = ? ORDER BY k', [prefix.length, prefix],
      );
      return rows.map((row) => [row.k, JSON.parse(row.v) as T] as [string, T]);
    }),
    clear: () => queued(async () => {
      // secure_delete overwrites the pages, so messages do not linger in the file after logout.
      await handle.execAsync('PRAGMA secure_delete = ON; DELETE FROM kv;');
      await handle.execAsync('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => undefined);
    }),
  };
}

export const localDb: LocalDb = resilientDb(openSqlite);
