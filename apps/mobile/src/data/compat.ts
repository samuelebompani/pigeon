// The one place that knows what a version 1 server leaves out. Everything the server says (answers and live events)
// passes here first, so stores and screens can trust the types of version 2.
import type { ChatSettings, ChatStateV2, ConversationV2, HomePayloadV2, MessageV2, ReplyPreviewV2 } from '@pigeon/shared';

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const DEFAULT_SETTINGS: ChatSettings = { mutedUntil: null, archived: false, pinned: false };

export function fullUser<T>(user: T): T {
  return isObject(user) && 'username' in user ? { ...user, displayName: user.displayName ?? null, avatarUrl: user.avatarUrl ?? null } : user;
}

const isMessage = (value: unknown): value is Loose => isObject(value) && 'chatId' in value && 'createdAt' in value && 'content' in value;

export function fullMessage(message: unknown): MessageV2 {
  const m = message as Loose;
  const reply = m.replyTo as Partial<ReplyPreviewV2> | null | undefined;
  return {
    ...m,
    authorKind: m.authorKind ?? (m.userId === null ? 'pigeon' : 'user'),
    author: fullUser(m.author ?? null), clientId: m.clientId ?? null, media: m.media ?? null, poll: m.poll ?? null,
    postcard: m.postcard ?? null, system: m.system ?? null, voice: m.voice ?? null, sticker: m.sticker ?? null,
    mentions: m.mentions ?? [], reactions: m.reactions ?? [],
    replyTo: reply
      ? {
        ...reply, mediaKind: reply.mediaKind ?? null, authorKind: reply.authorKind ?? (reply.userId === null ? 'pigeon' : 'user'),
        authorName: reply.authorName ?? null,
      }
      : null,
  } as unknown as MessageV2;
}
const messageOrNull = (value: unknown) => (isMessage(value) ? fullMessage(value) : null);

/** What tells a direct chat from a group. Version 1 only has direct chats, and says so by saying nothing. */
const identity = (c: Loose) => ({ kind: c.kind ?? 'direct', partner: fullUser(c.partner ?? null), group: c.group ?? null });
const settings = (value: unknown): ChatSettings => ({ ...DEFAULT_SETTINGS, ...(value as Partial<ChatSettings> | undefined) });

const fullConversation = (conversation: unknown): ConversationV2 => {
  const c = conversation as Loose;
  return {
    ...c, ...identity(c), settings: settings(c.settings), lastMessage: messageOrNull(c.lastMessage), pigeon: c.pigeon ?? null,
  } as unknown as ConversationV2;
};

export function fullHome(home: unknown): HomePayloadV2 {
  const h = home as Loose;
  const requests = (value: unknown) => list(value).map((r) => ({ ...(r as Loose), partner: fullUser((r as Loose).partner) }));
  return {
    ...h, conversations: list(h.conversations).map(fullConversation), incoming: requests(h.incoming), outgoing: requests(h.outgoing),
    totalUnread: h.totalUnread ?? 0,
  } as unknown as HomePayloadV2;
}

export function fullChat(state: unknown): ChatStateV2 {
  const s = state as Loose;
  return {
    ...s, ...identity(s), settings: settings(s.settings), members: s.members ?? [], pigeon: s.pigeon ?? null,
    partnerReadMessageId: s.partnerReadMessageId ?? 0, partnerDeliveredMessageId: s.partnerDeliveredMessageId ?? 0,
    messages: list(s.messages).map(fullMessage), pinned: messageOrNull(s.pinned),
  } as unknown as ChatStateV2;
}

const isChat = (data: Loose) => Array.isArray(data.messages) && 'rawStatus' in data;
const isHit = (value: unknown): value is Loose => isObject(value) && isMessage(value.message);
const hitOrMessage = (value: unknown): unknown =>
  (isHit(value) ? { ...value, ...identity(value), message: fullMessage(value.message) } : isMessage(value) ? fullMessage(value) : value);

/** Fills the gaps in any successful answer. Shapes it does not know pass through untouched. */
export function fullAnswer(data: unknown): unknown {
  if (!isObject(data)) return data;
  if (Array.isArray(data.conversations)) return fullHome(data);
  if (isChat(data)) return fullChat(data);
  const next: Loose = { ...data };
  if (isMessage(data.message)) next.message = fullMessage(data.message);
  if (isMessage(data.pinned)) next.pinned = fullMessage(data.pinned);
  if (isObject(data.user)) next.user = fullUser(data.user);
  if (isObject(data.result) && isObject(data.result.user)) next.result = { ...data.result, user: fullUser(data.result.user) };
  for (const key of ['messages', 'results', 'items']) if (Array.isArray(data[key])) next[key] = data[key].map(hitOrMessage);
  return next;
}

/** The same for a live event. */
export function fullEvent<T>(event: T): T {
  if (!isObject(event)) return event;
  const next: Loose = { ...event };
  if (isMessage(event.message)) next.message = fullMessage(event.message);
  if (isMessage(event.pinned)) next.pinned = fullMessage(event.pinned);
  if (event.type === 'chat:settings') next.settings = settings(event.settings);
  return next as T;
}

/** Whether an answer comes from a version 1 server. Null when it does not show. */
export function fromOldServer(data: unknown): boolean | null {
  if (!isObject(data)) return null;
  if (isObject(data.user)) return !('displayName' in data.user);
  if (isChat(data)) return !('settings' in data);
  const first = list(data.conversations)[0];
  return isObject(first) ? !('settings' in first) : null;
}
