import * as SecureStore from 'expo-secure-store';
import { assertName, type Vault } from './vault-types';

// Keychain on iOS, Keystore-encrypted preferences on Android. Neither can list its entries, so an index of
// names (not values) is kept for the wipe.
const INDEX = 'pigeon.vault.index';
const slot = (name: string) => `pigeon.vault.${assertName(name)}`;
// Not restored onto another phone: a secret chat belongs to one device.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

let tail: Promise<unknown> = Promise.resolve();
function queued<T>(run: () => Promise<T>): Promise<T> {
  const next = tail.then(run, run);
  tail = next.catch(() => undefined);
  return next;
}

async function readIndex(): Promise<string[]> {
  const raw = await SecureStore.getItemAsync(INDEX, OPTIONS);
  return raw ? (JSON.parse(raw) as string[]) : [];
}

export const vault: Vault = {
  get: (name) => queued(() => SecureStore.getItemAsync(slot(name), OPTIONS)),
  set: (name, value) => queued(async () => {
    const key = slot(name);
    const names = await readIndex();
    // Index first: a crash in between leaves a name without a value, never a value nobody can find.
    if (!names.includes(name)) await SecureStore.setItemAsync(INDEX, JSON.stringify([...names, name]), OPTIONS);
    await SecureStore.setItemAsync(key, value, OPTIONS);
  }),
  remove: (name) => queued(async () => {
    await SecureStore.deleteItemAsync(slot(name), OPTIONS);
    await SecureStore.setItemAsync(INDEX, JSON.stringify((await readIndex()).filter((n) => n !== name)), OPTIONS);
  }),
  clear: () => queued(async () => {
    for (const name of await readIndex()) await SecureStore.deleteItemAsync(slot(name), OPTIONS);
    await SecureStore.deleteItemAsync(INDEX, OPTIONS);
  }),
};
