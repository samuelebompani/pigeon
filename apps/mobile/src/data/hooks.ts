import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { DeliveryState, Locale, MePatchV2, MeV2, Me, NestPayload, ThemePreference, UserV2 } from '@pigeon/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';
import { useThemePreference } from '../theme-provider';
import { store, sync } from './client';
import { isGone } from './sync';
import type { ChatInfo, ChatMessage, Draft, Presence } from './model';
import type { HomeState, Topic } from './store';

/** Reads one piece of the store and re-renders only when that topic changes. */
export function useStore<T>(topic: Topic, read: () => T): T {
  const subscribe = useCallback((listener: () => void) => store.subscribe(topic, listener), [topic]);
  return useSyncExternalStore(subscribe, read, read);
}

/** True while the realtime connection is up. */
export function useOnline(): boolean {
  return useStore('status', store.isOnline);
}

export type UseHome = HomeState & { refresh: () => Promise<void> };
/** Conversations (pinned first), requests and unread total. Rows keep their identity until they change. */
export function useHome(): UseHome {
  const home = useStore('home', store.getHome);
  return useMemo(() => ({ ...home, refresh: () => sync.loadHome() }), [home]);
}

export function useConversation(chatId: number) {
  return useStore(`conversation:${chatId}`, () => store.getConversation(chatId));
}

export type UseChat = {
  info: ChatInfo | null;
  /** Only true when there is nothing to show yet. */
  loading: boolean;
  error: unknown;
  /** The chat no longer exists for this user: leave the screen. */
  gone: boolean;
  reload: () => Promise<void>;
};
/** Opens a chat: shows the cached copy, loads the newest page and keeps both fresh while mounted. */
export function useChat(chatId: number): UseChat {
  const view = useStore(`chat:${chatId}`, () => store.getChat(chatId));
  useEffect(() => (Number.isFinite(chatId) ? sync.openChat(chatId) : undefined), [chatId]);
  return useMemo(() => ({
    info: view.info, loading: !view.info && !view.error, error: view.error,
    gone: !Number.isFinite(chatId) || isGone(view.error), reload: () => sync.loadChat(chatId),
  }), [view, chatId]);
}

export type UseMessages = {
  /** Oldest first, waiting messages last. Unchanged messages keep their identity: memoise rows. */
  messages: ChatMessage[];
  hasMore: boolean;
  loadingOlder: boolean;
  loadOlder: () => Promise<void>;
  /** Where the "new messages" divider goes. */
  firstUnreadId: number | null;
};
/** Needs useChat(chatId) mounted on the same screen. */
export function useMessages(chatId: number): UseMessages {
  const messages = useStore(`messages:${chatId}`, () => store.getMessages(chatId));
  const { hasMore, loadingOlder, firstUnreadId } = useStore(`chat:${chatId}`, () => store.getChat(chatId));
  const loadOlder = useCallback(() => sync.loadOlder(chatId).catch(() => undefined), [chatId]);
  return { messages, hasMore, loadingOlder, loadOlder, firstUnreadId };
}

/** For very long lists: changes only when messages are added or removed. Pair with useMessage(). */
export function useMessageKeys(chatId: number): string[] {
  return useStore(`keys:${chatId}`, () => store.getMessageKeys(chatId));
}
export function useMessage(chatId: number, key: string): ChatMessage | null {
  return useStore(`message:${chatId}:${key}`, () => store.getMessage(chatId, key));
}

/** Ticks of one of my own messages. Re-renders only when its state changes. */
export function useDelivery(chatId: number, message: ChatMessage): DeliveryState {
  return useStore(`receipts:${chatId}`, () => store.getDelivery(chatId, message));
}

/** 0 to 1 while the file of a waiting message is uploading, otherwise null. */
export function useUploadProgress(message: Pick<ChatMessage, 'clientId'>): number | null {
  const id = message.clientId ?? '';
  return useStore(`upload:${id}`, () => store.getUpload(id));
}

/** Marks the chat as read while `active` (screen focused and app visible). */
export function useMarkRead(chatId: number, active: boolean): void {
  const newest = useStore(`messages:${chatId}`, () => store.getServerMessages(chatId).at(-1)?.id ?? 0);
  const online = useOnline();
  const status = useStore(`chat:${chatId}`, () => store.getChat(chatId).info?.rawStatus);
  useEffect(() => {
    if (active && newest > 0) sync.markRead(chatId);
  }, [chatId, active, newest, online, status]);
}

export function usePresence(userId: number | null | undefined): Presence {
  const id = userId ?? 0;
  return useStore(`presence:${id}`, () => store.getPresence(id));
}

/** Who is typing here, me excluded. In a direct chat it is the partner. */
export function useTyping(chatId: number): UserV2[] {
  const ids = useStore(`typing:${chatId}`, () => store.getTyping(chatId));
  return useMemo(() => {
    const info = store.getChat(chatId).info;
    const partner = store.getConversation(chatId)?.partner ?? info?.partner;
    const people = [...(info?.members.map((m) => m.user) ?? []), ...(partner ? [partner] : [])];
    return ids.map((id) => people.find((u) => u.id === id)).filter((u): u is UserV2 => Boolean(u));
  }, [ids, chatId]);
}

export function useDraft(chatId: number): [Draft, (draft: Draft) => void] {
  const draft = useStore(`draft:${chatId}`, () => store.getDraft(chatId));
  const set = useCallback((next: Draft) => sync.setDraft(chatId, next), [chatId]);
  return [draft, set];
}

export type UseNest = { nest: NestPayload | null; loading: boolean; error: unknown; refresh: () => Promise<void> };
/** Pigeon, progress and candidates of a chat. Actions are in `nest` from data/actions. */
export function useNest(chatId: number): UseNest {
  const nest = useStore(`nest:${chatId}`, () => store.getNest(chatId));
  const online = useOnline();
  const [state, setState] = useState<{ loading: boolean; error: unknown }>({ loading: true, error: null });
  const refresh = useCallback(async () => {
    setState({ loading: true, error: null });
    try {
      await sync.loadNest(chatId);
      setState({ loading: false, error: null });
    } catch (error) {
      setState({ loading: false, error });
    }
  }, [chatId]);
  useEffect(() => {
    void refresh();
  }, [refresh, online]);
  return { nest, loading: state.loading && !nest, error: state.error, refresh };
}

export type SettingsPatch = MePatchV2 &
  Partial<Pick<Me, 'username' | 'avatarEmoji' | 'avatarColor' | 'notifyMessages' | 'notifyPigeon' | 'readReceipts' | 'showLastSeen'>>;
/** Profile, preferences, theme and language. */
export function useSettings() {
  const { session, updateUser } = useAuth();
  const { locale, setLocale } = useI18n();
  const { preference, setPreference } = useThemePreference();
  const me = (session?.user ?? null) as MeV2 | null;
  const update = useCallback((patch: SettingsPatch) => updateUser(patch), [updateUser]);
  const setTheme = useCallback((theme: ThemePreference) => {
    setPreference(theme);
    // The phone has already changed; the account copy is for the next device.
    if (me) updateUser({ theme }).catch(() => undefined);
  }, [me, setPreference, updateUser]);
  return { me, update, theme: preference, setTheme, locale, setLocale: setLocale as (next: Locale) => void };
}
