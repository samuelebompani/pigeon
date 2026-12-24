import { committed } from './idb';
import { assertName, type Vault } from './vault-types';

// Browsers have no keychain. Values are encrypted with a non-extractable AES key, but that only stops page
// scripts from reading the key itself. It does NOT protect a copy of the browser profile: Chrome writes even
// non-extractable keys to disk in the clear, next to the values. Scripts running in the page can also use the
// key. Only a passphrase typed each time would change this.
const STORE = 'vault';
const WRAP = '__wrap';
type Sealed = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB error'));
  });
}

let database: Promise<IDBDatabase> | null = null;
function connect(): Promise<IDBDatabase> {
  database ??= (() => {
    const request = indexedDB.open('pigeon-vault', 1);
    request.onupgradeneeded = () => void request.result.createObjectStore(STORE);
    return done(request);
  })().catch((err) => {
    database = null;
    throw err;
  });
  return database;
}

async function run<T>(mode: IDBTransactionMode, call: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  let db = await connect();
  try {
    return await done(call(db.transaction(STORE, mode).objectStore(STORE)));
  } catch (err) {
    if ((err as DOMException)?.name !== 'InvalidStateError') throw err;
    // Safari closes the database of a suspended app.
    database = null;
    db = await connect();
    return done(call(db.transaction(STORE, mode).objectStore(STORE)));
  }
}

/** Resolves when the change is on disk, not when the browser has merely accepted it. */
async function write(call: (store: IDBObjectStore) => unknown): Promise<void> {
  const attempt = async () => {
    const tx = (await connect()).transaction(STORE, 'readwrite', { durability: 'strict' });
    const finished = committed(tx);
    call(tx.objectStore(STORE));
    await finished;
  };
  try {
    await attempt();
  } catch (err) {
    if ((err as DOMException)?.name !== 'InvalidStateError') throw err;
    database = null; // Safari closes the database of a suspended app
    await attempt();
  }
}

async function wrappingKey(): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) throw new Error('Secure storage needs https');
  const known = (await run('readonly', (s) => s.get(WRAP))) as CryptoKey | undefined;
  if (known) return known;
  const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  // `add` refuses to overwrite, so two tabs starting together end up with the same key.
  await write((s) => s.add(fresh, WRAP)).catch(() => undefined);
  return (await run('readonly', (s) => s.get(WRAP))) as CryptoKey;
}

export const vault: Vault = {
  async get(name) {
    const sealed = (await run('readonly', (s) => s.get(assertName(name)))) as Sealed | undefined;
    if (!sealed) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, await wrappingKey(), sealed.data);
    return new TextDecoder().decode(plain);
  },
  async set(name, value) {
    assertName(name);
    const key = await wrappingKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value));
    await write((s) => s.put({ iv, data } satisfies Sealed, name));
  },
  async remove(name) {
    await write((s) => s.delete(assertName(name)));
  },
  async clear() {
    await write((s) => s.clear());
  },
};
