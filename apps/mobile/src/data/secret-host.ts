// Owns the one SecretChats instance of the signed-in person. Loaded on demand: if the cryptography cannot start on
// a device, secret chats are "unavailable" and everything else goes on.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { SecretChatView } from '../secret/manager';
import { Platform } from 'react-native';
import { processLocks, strictRecords, strictVault, webLocks } from '../secret/adapters';
import type { SecretMessage } from '../secret/session';
import { createWipe } from '../secret/wipe';
import { storage } from '../storage';
import { localDb } from './open-db';
import { vault } from './vault';

type Manager = ReturnType<typeof import('../secret/create').createSecretChats>;
type Host = { status: 'off' | 'ready' | 'unavailable'; manager: Manager | null; /** Why the first sync failed. */ error: unknown };

const OFF: Host = { status: 'off', manager: null, error: null };
const NO_CHATS: readonly SecretChatView[] = [];
const NO_MESSAGES: readonly SecretMessage[] = [];
let host: Host = OFF;
const listeners = new Set<() => void>();
const subscribeHost = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: Host): void {
  host = next;
  for (const listener of [...listeners]) listener();
}

const wipe = createWipe({
  mark: strictVault(storage),
  vault,
  records: strictRecords(localDb),
  locks: Platform.OS === 'web' ? webLocks(typeof navigator === 'undefined' ? undefined : navigator.locks) : processLocks(),
});
/** Finishes a logout that was cut short. Called when the app starts, also with nobody signed in. */
export const finishSecretWipe = (): Promise<void> => wipe.finish();

/** Changes when the session ends: a start that was still waiting is then forgotten. */
let turn = 0;

export async function startSecretChats(userId: number): Promise<void> {
  if (host.manager) return;
  turn += 1;
  const mine = turn;
  try {
    // First, or an old mark would later take the keys made from now on.
    await finishSecretWipe();
    if (mine !== turn) return;
    const { createSecretChats } = require('../secret/create') as typeof import('../secret/create');
    const manager = createSecretChats(userId);
    set({ status: 'ready', manager, error: null });
    manager.start().catch((error: unknown) => {
      if (host.manager === manager) set({ ...host, error });
    });
  } catch (error) {
    if (mine !== turn) return;
    // Only the name: messages and values stay out of the logs here.
    console.warn('[secret] not available:', (error as Error)?.name);
    set({ status: 'unavailable', manager: null, error });
  }
}

/** This session cannot use the disk. */
export function secretChatsUnavailable(): void {
  if (!host.manager) set({ status: 'unavailable', manager: null, error: null });
}

/** The app is closing or reloading, or the session expired: keeps keys and letters. */
export function stopSecretChats(): void {
  turn += 1;
  const { manager } = host;
  set(OFF);
  manager?.stop();
}

/** Logout: letters leave the memory at once, then keys and texts leave the disk. */
export async function destroySecretChats(): Promise<void> {
  const { manager } = host;
  turn += 1;
  set(OFF);
  await wipe.run(manager ? () => manager.destroyAll() : undefined);
}

export type UseSecretChats = Host & { chats: readonly SecretChatView[] };
/** Secret chats of the signed-in person. Act through `manager`; it is null unless `status` is "ready". */
export function useSecretChats(): UseSecretChats {
  const current = useSyncExternalStore(subscribeHost, () => host, () => host);
  const { manager } = current;
  const subscribe = useCallback((listener: () => void) => manager?.subscribe(listener) ?? (() => undefined), [manager]);
  const read = () => manager?.getChats() ?? NO_CHATS;
  return { ...current, chats: useSyncExternalStore(subscribe, read, read) };
}

/** Letters of one secret chat, in memory only while the screen is open. */
export function useSecretMessages(chatId: number): { messages: readonly SecretMessage[]; loading: boolean; error: unknown } {
  const { manager } = useSecretChats();
  const [state, setState] = useState<{ loading: boolean; error: unknown }>({ loading: true, error: null });
  const subscribe = useCallback((listener: () => void) => manager?.subscribe(listener) ?? (() => undefined), [manager]);
  const read = () => manager?.getMessages(chatId) ?? NO_MESSAGES;
  const messages = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (!manager) return;
    let active = true;
    setState({ loading: true, error: null });
    manager.openChat(chatId).then(
      () => active && setState({ loading: false, error: null }),
      (error: unknown) => active && setState({ loading: false, error }),
    );
    return () => {
      active = false;
      manager.leaveChat(chatId);
    };
  }, [manager, chatId]);
  return { messages, ...state };
}
