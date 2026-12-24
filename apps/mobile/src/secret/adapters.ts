// Turns the app's storage into the strict kind this folder needs. No React Native imports, so tests can use it.
import type { KeyVault, Locks, RecordStore, TabChannel } from './platform';

/** The part of data/local-db.ts used here. */
type CacheDb = {
  get<T>(key: string): Promise<T | null>;
  /** True only when the value will survive a restart. */
  save(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<void>;
  entries<T>(prefix: string): Promise<Array<[string, T]>>;
};

/**
 * The cache hides write errors, and falls back to memory when the database cannot be opened. Here either would
 * lose letters the server is then told to destroy, so a write counts only if it is on disk and reads back.
 */
export function strictRecords(db: CacheDb): RecordStore {
  return {
    get: (key) => db.get<string>(key),
    set: async (key, value) => {
      if (!(await db.save(key, value))) throw new Error('Record would not survive a restart');
      if ((await db.get<string>(key)) !== value) throw new Error('Record was not saved');
    },
    remove: async (key) => {
      await db.remove(key);
      if ((await db.get(key)) !== null) throw new Error('Record was not removed');
    },
    entries: (prefix) => db.entries<string>(prefix),
  };
}

export function strictVault(vault: KeyVault): KeyVault {
  return {
    get: (name) => vault.get(name),
    set: async (name, value) => {
      await vault.set(name, value);
      if ((await vault.get(name)) !== value) throw new Error('Key was not saved');
    },
    remove: async (name) => {
      await vault.remove(name);
      if ((await vault.get(name)) !== null) throw new Error('Key was not removed');
    },
  };
}

/** Enough where the app runs only once: phones, tests, and browsers without Web Locks (see README). */
export function processLocks(): Locks {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(name: string, task: () => Promise<T>): Promise<T> {
      const result = (tails.get(name) ?? Promise.resolve()).then(task);
      const tail = result.then(() => undefined, () => undefined);
      tails.set(name, tail);
      void tail.then(() => {
        if (tails.get(name) === tail) tails.delete(name);
      });
      return result;
    },
  };
}

type LockManagerLike = { request(name: string, task: () => Promise<unknown>): Promise<unknown> };

export function webLocks(manager: LockManagerLike | undefined): Locks {
  if (!manager) return processLocks();
  return { run: <T>(name: string, task: () => Promise<T>) => manager.request(name, task) as Promise<T> };
}

export function tabChannel(name: string): TabChannel | undefined {
  if (typeof BroadcastChannel === 'undefined') return undefined;
  const channel = new BroadcastChannel(name);
  return {
    post: (chatId) => channel.postMessage(chatId),
    listen: (handler) => {
      const onMessage = (event: { data: unknown }) => {
        if (typeof event.data === 'number') handler(event.data);
      };
      channel.addEventListener('message', onMessage as never);
      return () => {
        channel.removeEventListener('message', onMessage as never);
        channel.close();
      };
    },
  };
}
