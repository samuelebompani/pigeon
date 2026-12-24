/** Small key/value store behind the offline cache. SQLite on phones, IndexedDB on the web, memory in tests. */
export interface LocalDb {
  get<T>(key: string): Promise<T | null>;
  /** Like `get`, but tells "nothing there" from "could not look". `read` is false for the memory fallback too. */
  read<T>(key: string): Promise<{ read: boolean; value: T | null }>;
  set(key: string, value: unknown): Promise<void>;
  /**
   * Like `set`, but resolves true only once the value is committed to disk, and false in every other case,
   * memory fallback included. Never throws. For what the server does not have yet, and for secret chat keys.
   */
  save(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** All entries whose key starts with `prefix`, sorted by key. */
  entries<T>(prefix: string): Promise<Array<[string, T]>>;
  clear(): Promise<void>;
}

export function memoryDb(data: Map<string, unknown> = new Map()): LocalDb {
  const get = async <T>(key: string) => (data.has(key) ? (structuredCloneSafe(data.get(key)) as T) : null);
  return {
    get,
    read: async <T>(key: string) => ({ read: true, value: await get<T>(key) }),
    set: async (key, value) => void data.set(key, structuredCloneSafe(value)),
    save: async (key, value) => {
      data.set(key, structuredCloneSafe(value));
      return true;
    },
    remove: async (key) => void data.delete(key),
    entries: async <T>(prefix: string) =>
      [...data.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, value]) => [key, structuredCloneSafe(value) as T] as [string, T]),
    clear: async () => data.clear(),
  };
}

/** For a session that must not touch the disk: works like the real one and admits that nothing is saved. */
export function volatileDb(): LocalDb {
  const memory = memoryDb();
  return {
    ...memory,
    save: async (key, value) => {
      await memory.set(key, value);
      return false;
    },
  };
}

function structuredCloneSafe<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/**
 * Opens the real store lazily and falls back to memory if it cannot be used (private mode, full disk,
 * missing native module). The cache is a convenience: it must never stop the app from starting.
 */
export function resilientDb(open: () => Promise<LocalDb>): LocalDb {
  let opened: Promise<LocalDb> | null = null;
  let onDisk = true;
  const db = () => {
    opened ??= open().then((real) => {
      onDisk = true;
      return real;
    }, (err) => {
      console.warn('[cache] using memory only:', (err as Error)?.message);
      onDisk = false;
      return volatileDb();
    });
    return opened;
  };
  const guard = async <T>(run: (target: LocalDb) => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await run(await db());
    } catch (err) {
      console.warn('[cache]', (err as Error)?.message);
      return fallback;
    }
  };
  return {
    get: <T>(key: string) => guard((d) => d.get<T>(key), null),
    // Asked once at the start of a session: the moment to try again a database that did not open before.
    read: async <T>(key: string) => {
      await db();
      if (!onDisk) opened = null;
      return guard(async (d) => (onDisk ? d.read<T>(key) : { read: false, value: null }), { read: false, value: null });
    },
    set: (key, value) => guard((d) => d.set(key, value), undefined),
    save: (key, value) => guard((d) => d.save(key, value), false),
    remove: (key) => guard((d) => d.remove(key), undefined),
    entries: <T>(prefix: string) => guard((d) => d.entries<T>(prefix), []),
    clear: () => guard((d) => d.clear(), undefined),
  };
}
