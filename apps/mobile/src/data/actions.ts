// Everything a screen can ask for. Functions that change something visible update the store at once and put
// it back if the server refuses. They throw ApiRequestError: show it with useErrorText().
import type {
  BookmarkItem, ChatMember, ChatSettings, ChatStateV2, DiaryEntry, DovecotePigeon, GameId, InvitePreview, MediaKind,
  MemberRole, MessageHitV2, MessageV2, PigeonProgress, PigeonStyle, ReportReason, SearchResult, SecretChatInfo,
  SecretEnvelope,
} from '@pigeon/shared';
import { API_URL, APP_URL } from '../config';
import { http, store, sync } from './client';
import { toggleReaction, type Draft, type LocalFile, type OutgoingMessage } from './model';

const get = <T,>(path: string, signal?: AbortSignal) => http.request<T>(path, { signal });
const post = <T,>(path: string, body: unknown = {}) => http.request<T>(path, { method: 'POST', body });
const patch = <T,>(path: string, body: unknown) => http.request<T>(path, { method: 'PATCH', body });
const del = <T,>(path: string, body?: unknown) => http.request<T>(path, { method: 'DELETE', body });
const query = (params: Record<string, string | number | undefined>) => {
  const parts = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return parts.length ? `?${parts.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}` : '';
};

/** The server takes 100 characters: the start of a pasted text finds it as well. Never half an emoji. */
const searchText = (q: string) => q.trim().slice(0, 100).replace(/[\ud800-\udbff]$/, '');

/** Shows `change` immediately; the server's answer, or the old version, replaces it. */
async function optimistic(message: MessageV2, change: Partial<MessageV2>, call: () => Promise<{ message: MessageV2 | null }>) {
  store.replace(message.chatId, { ...message, ...change });
  try {
    const { message: next } = await call();
    if (next) store.replace(message.chatId, next);
  } catch (error) {
    store.replace(message.chatId, message);
    throw error;
  }
}

// --- Messages --------------------------------------------------------------------
export const messages = {
  /** Never fails and never waits: the bubble appears now and the outbox does the rest. */
  send: (chatId: number, message: OutgoingMessage) => sync.send(chatId, message),
  retry: (clientId: string) => sync.outbox?.retry(clientId) ?? Promise.resolve(),
  /** Removes a waiting or failed message and stops its upload. */
  discard: (clientId: string) => sync.outbox?.discard(clientId) ?? Promise.resolve(),
  /** Unsent messages on this device. Ask before logging out when it is not zero. */
  waiting: () => sync.outbox?.size ?? 0,

  edit: (message: MessageV2, content: string) =>
    optimistic(message, { content: content.trim(), editedAt: new Date().toISOString() },
      () => patch(`/api/messages/${message.id}`, { content })),
  remove: (message: MessageV2) =>
    optimistic(message, { content: '', sticker: null, media: null, voice: null, poll: null, reactions: [], deletedAt: new Date().toISOString() },
      () => del(`/api/messages/${message.id}`)),
  react: (message: MessageV2, emoji: string) => {
    const next = toggleReaction(message.reactions, emoji, store.me?.id ?? 0);
    return optimistic(message, { reactions: next }, () => post(`/api/messages/${message.id}/reactions`, { emoji }));
  },
  bookmark: (message: MessageV2) =>
    optimistic(message, { bookmarked: !message.bookmarked }, () => post(`/api/messages/${message.id}/bookmark`)),
  vote: async (message: MessageV2, options: number[]) => {
    const { message: next } = await post<{ message?: MessageV2 }>(`/api/messages/${message.id}/vote`, { options });
    if (next) store.replace(message.chatId, next);
  },
  /** The pigeon picks one of the most voted answers, once per poll. */
  peckPoll: async (message: MessageV2) => {
    const { message: next } = await post<{ message?: MessageV2 }>(`/api/messages/${message.id}/poll/peck`);
    if (next) store.replace(message.chatId, next);
  },
  closePoll: async (message: MessageV2) => {
    const { message: next } = await post<{ message?: MessageV2 }>(`/api/messages/${message.id}/poll/close`);
    if (next) store.replace(message.chatId, next);
  },
  /** Use the same `clientId` when trying again: the answer may be all that got lost. */
  forward: (message: MessageV2, toChatId: number, clientId: string) =>
    post<{ message: MessageV2 }>(`/api/messages/${message.id}/forward`, { toChatId, clientId }),
  bookmarks: () => get<{ items: Array<MessageHitV2 | BookmarkItem> }>('/api/me/bookmarks'),
};

// --- Chats --------------------------------------------------------------------------
async function changeSettings(chatId: number, change: Partial<ChatSettings>): Promise<void> {
  const before = store.getConversation(chatId)?.settings ?? store.getChat(chatId).info?.settings;
  const apply = (settings: ChatSettings) => {
    store.updateConversation(chatId, (c) => ({ ...c, settings }));
    store.patchInfo(chatId, { settings });
  };
  if (before) apply({ ...before, ...change });
  try {
    await patch(`/api/chats/${chatId}/settings`, change);
  } catch (error) {
    if (before) apply(before);
    throw error;
  }
}

/** Runs a call that changes the state of a chat, then reloads what shows it. */
async function andReload<T>(chatId: number, call: Promise<T>): Promise<T> {
  const result = await call;
  void sync.loadHome();
  if (store.hasChat(chatId)) void sync.loadChat(chatId);
  return result;
}

export const chats = {
  refreshHome: () => sync.loadHome(),
  reload: (chatId: number) => sync.loadChat(chatId),
  loadUntil: (chatId: number, messageId: number) => sync.loadUntil(chatId, messageId),
  markRead: (chatId: number) => sync.markRead(chatId),
  /** Call on every change of the text field. */
  typing: (chatId: number) => sync.typing(chatId),
  stopTyping: (chatId: number) => sync.stopTyping(chatId),
  setDraft: (chatId: number, draft: Draft) => sync.setDraft(chatId, draft),

  findUser: (username: string) => get<{ result: SearchResult | null }>(`/api/users/${encodeURIComponent(username.trim())}`),
  /** First message to somebody new. */
  request: async (username: string, content: string) => {
    const result = await post<{ chatId: number }>('/api/chats/request', { username, content });
    void sync.loadHome();
    return result;
  },
  accept: (chatId: number) => andReload(chatId, post(`/api/chats/${chatId}/accept`)),
  decline: (chatId: number) => andReload(chatId, post(`/api/chats/${chatId}/decline`)),
  cancelRequest: async (chatId: number) => {
    await post(`/api/chats/${chatId}/cancel`);
    sync.forgetChat(chatId);
    void sync.loadHome();
  },
  block: (chatId: number) => andReload(chatId, post(`/api/chats/${chatId}/block`)),
  unblock: (chatId: number) => andReload(chatId, del(`/api/chats/${chatId}/block`)),
  /** In a group say who or what: `userId` or `messageId`. */
  report: (chatId: number, report: { reason: ReportReason; details?: string; userId?: number; messageId?: number }) =>
    post(`/api/chats/${chatId}/report`, report),

  mute: (chatId: number, until: Date | null) => changeSettings(chatId, { mutedUntil: until?.toISOString() ?? null }),
  archive: (chatId: number, archived: boolean) => changeSettings(chatId, { archived }),
  markUnread: (chatId: number) => changeSettings(chatId, { markedUnread: true }),
  pinToTop: (chatId: number, pinned: boolean) => changeSettings(chatId, { pinned }),
  setDisappearing: async (chatId: number, seconds: number) => {
    await post(`/api/chats/${chatId}/disappearing`, { seconds });
    store.patchInfo(chatId, { disappearingSeconds: seconds });
  },
  pinMessage: async (chatId: number, messageId: number | null) => {
    const { pinned } = messageId === null
      ? await del<{ pinned: null }>(`/api/chats/${chatId}/pin`)
      : await post<{ pinned: MessageV2 | null }>(`/api/chats/${chatId}/pin`, { messageId });
    store.patchInfo(chatId, { pinned });
  },

  search: (chatId: number, q: string, signal?: AbortSignal) =>
    get<{ results: MessageV2[] }>(`/api/chats/${chatId}/search${query({ q: searchText(q) })}`, signal),
  searchAll: (q: string, signal?: AbortSignal) =>
    get<{ results: MessageHitV2[] }>(`/api/search/messages${query({ q: searchText(q) })}`, signal),
  gallery: (chatId: number, kind?: MediaKind | 'postcard', before?: number) =>
    get<{ messages: MessageV2[]; hasMore: boolean }>(`/api/chats/${chatId}/media${query({ kind, before })}`),
};

// --- Groups -----------------------------------------------------------------------------
export const groups = {
  create: async (title: string, usernames: string[]) => {
    const result = await post<{ chatId: number }>('/api/chats/group', { title, usernames });
    await sync.loadHome();
    return result;
  },
  update: (chatId: number, change: { title?: string; description?: string; avatarMediaId?: number | null }) =>
    andReload(chatId, patch(`/api/chats/${chatId}/group`, change)),
  members: (chatId: number) => get<{ members: ChatMember[] }>(`/api/chats/${chatId}/members`),
  add: (chatId: number, usernames: string[]) => andReload(chatId, post(`/api/chats/${chatId}/members`, { usernames })),
  setRole: (chatId: number, userId: number, role: MemberRole) =>
    andReload(chatId, patch(`/api/chats/${chatId}/members/${userId}`, { role })),
  remove: (chatId: number, userId: number) => andReload(chatId, del(`/api/chats/${chatId}/members/${userId}`)),
  leave: async (chatId: number) => {
    await del(`/api/chats/${chatId}/members/${store.me?.id}`);
    sync.forgetChat(chatId);
  },
  resetInvite: (chatId: number) => andReload(chatId, post<{ inviteCode: string }>(`/api/chats/${chatId}/invite/reset`)),
  invite: (code: string) => get<{ invite: InvitePreview }>(`/api/invites/${encodeURIComponent(code)}`),
  join: async (code: string) => {
    const result = await post<{ chatId: number }>(`/api/invites/${encodeURIComponent(code)}/join`);
    await sync.loadHome();
    return result;
  },
  /** Link that opens the app, or the web app where it is not installed. */
  inviteLink: (code: string) => `${APP_URL}/invite/${code}`,
};

// --- Pigeon ---------------------------------------------------------------------------------
async function pigeonAction(chatId: number, body: { action: string; [key: string]: unknown }): Promise<void> {
  await post(`/api/chats/${chatId}/pigeon`, body);
  await sync.loadNest(chatId).catch(() => undefined);
}

export const nest = {
  refresh: (chatId: number) => sync.loadNest(chatId),
  dovecote: () => get<{ pigeons: DovecotePigeon[] }>('/api/dovecote'),
  adopt: (chatId: number, poolId: number) => pigeonAction(chatId, { action: 'request', poolId }),
  accept: (chatId: number) => pigeonAction(chatId, { action: 'accept' }),
  decline: (chatId: number) => pigeonAction(chatId, { action: 'decline' }),
  cancel: (chatId: number) => pigeonAction(chatId, { action: 'cancel' }),
  feed: (chatId: number) => pigeonAction(chatId, { action: 'feed' }),
  pet: (chatId: number) => pigeonAction(chatId, { action: 'pet' }),
  style: (chatId: number, style: PigeonStyle) => pigeonAction(chatId, { action: 'style', style }),
  scenery: (chatId: number, scenery: string) => pigeonAction(chatId, { action: 'scenery', scenery }),
  rename: (chatId: number, name: string) => pigeonAction(chatId, { action: 'rename', name }),
  diary: (chatId: number, before?: number) =>
    get<{ entries: DiaryEntry[]; hasMore: boolean }>(`/api/chats/${chatId}/diary${query({ before })}`),
  submitScore: async (chatId: number, game: GameId, score: number) => {
    const { progress } = await post<{ progress: PigeonProgress | null }>(`/api/chats/${chatId}/games/${game}/score`, { score });
    const current = store.getNest(chatId);
    if (current) store.setNest(chatId, { ...current, progress });
    return progress;
  },
};

// --- Secret chats ------------------------------------------------------------------------------
// Transport only. Keys and plaintext belong to the secret-chat code and never go through the store or cache.
export const secret = {
  list: () => get<{ chats: SecretChatInfo[] }>('/api/secret'),
  request: (username: string, publicKey: string) => post<{ chat: SecretChatInfo }>('/api/secret', { username, publicKey }),
  accept: (chatId: number, publicKey: string) => post<{ chat: SecretChatInfo }>(`/api/secret/${chatId}/accept`, { publicKey }),
  close: (chatId: number) => del(`/api/secret/${chatId}`),
  envelopes: (chatId: number, after = 0) => get<{ envelopes: SecretEnvelope[]; hasMore: boolean }>(`/api/secret/${chatId}/envelopes?after=${after}`),
  send: (chatId: number, envelope: Pick<SecretEnvelope, 'counter' | 'nonce' | 'ciphertext'>) =>
    post<{ envelope: SecretEnvelope }>(`/api/secret/${chatId}/envelopes`, envelope),
  ack: (chatId: number, upToId: number) => post(`/api/secret/${chatId}/ack`, { upToId }),
};

// --- Files -----------------------------------------------------------------------------------------
/** Uploads a profile or group picture; pass the id as avatarMediaId. Messages use messages.send instead. */
export async function uploadAvatar(file: LocalFile, onProgress?: (fraction: number) => void): Promise<number> {
  const { media } = await http.upload<{ media: { mediaId?: number; id?: number } }>('/api/media?kind=avatar', async () => {
    const form = new FormData();
    if (file.uri.startsWith('blob:') || file.uri.startsWith('data:')) {
      form.append('file', await (await fetch(file.uri)).blob(), file.name);
    } else {
      form.append('file', { uri: file.uri, name: file.name, type: file.mime } as unknown as Blob);
    }
    return form;
  }, { onProgress });
  return (media.mediaId ?? media.id) as number;
}

/** Server paths become full addresses; local files (messages still being sent) stay as they are. */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith('/') ? `${API_URL}${url}` : url;
}

export type { ChatStateV2 };
