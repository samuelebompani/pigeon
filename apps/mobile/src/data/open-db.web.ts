import { committed } from './idb';
import { resilientDb, type LocalDb } from './local-db';

const STORE = 'kv';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB error'));
  });
}

async function openIndexedDb(): Promise<LocalDb> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
  const connect = async () => {
    const request = indexedDB.open('pigeon-cache', 1);
    request.onupgradeneeded = () => void request.result.createObjectStore(STORE);
    return done(request);
  };
  let database = await connect();
  const store = async (mode: IDBTransactionMode, options?: IDBTransactionOptions) => {
    try {
      return database.transaction(STORE, mode, options).objectStore(STORE);
    } catch {
      // Safari drops the connection of a suspended home-screen app.
      database = await connect();
      return database.transaction(STORE, mode, options).objectStore(STORE);
    }
  };
  const get = async <T>(key: string) => ((await done((await store('readonly')).get(key))) as T | undefined) ?? null;
  return {
    get,
    read: async <T>(key: string) => ({ read: true, value: await get<T>(key) }),
    set: async (key, value) => void (await done((await store('readwrite')).put(value, key))),
    save: async (key, value) => {
      // "strict" waits for the disk; the default may answer while the data is still in the system's memory.
      const target = await store('readwrite', { durability: 'strict' });
      const written = committed(target.transaction);
      target.put(value, key);
      await written;
      return true;
    },
    remove: async (key) => void (await done((await store('readwrite')).delete(key))),
    entries: async <T>(prefix: string) => {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      const target = await store('readonly');
      const [keys, values] = await Promise.all([done(target.getAllKeys(range)), done(target.getAll(range))]);
      return keys.map((key, i) => [String(key), values[i] as T] as [string, T]);
    },
    clear: async () => void (await done((await store('readwrite')).clear())),
  };
}

export const localDb: LocalDb = resilientDb(openIndexedDb);
