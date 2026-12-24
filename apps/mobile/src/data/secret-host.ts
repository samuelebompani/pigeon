// Owns the one SecretChats instance of the signed-in person. Loaded on demand: if the cryptography cannot start on
// a device, secret chats are "unavailable" and everything else goes on.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { SecretChatView } from '../secret/manager';
import type { SecretMessage } from '../secret/session';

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

export function startSecretChats(userId: number): void {
  if (host.manager) return;
  try {
    const { createSecretChats } = require('../secret/create') as typeof import('../secret/create');
    const manager = createSecretChats(userId);
    set({ status: 'ready', manager, error: null });
    manager.start().catch((error: unknown) => {
      if (host.manager === manager) set({ ...host, error });
    });
  } catch (error) {
    // Only the name: messages and values stay out of the logs here.
    console.warn('[secret] not available:', (error as Error)?.name);
    set({ status: 'unavailable', manager: null, error });
  }
}

/** The app is closing or reloading: keeps keys and letters. */
export function stopSecretChats(): void {
  const { manager } = host;
  set(OFF);
  manager?.stop();
}

/** Logout: letters leave the memory at once, then keys and texts leave the disk. */
export async function destroySecretChats(): Promise<void> {
  const { manager } = host;
  set(OFF);
  await manager?.destroyAll();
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
