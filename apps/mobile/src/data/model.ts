// Client-side shapes built from the server contract, plus the small pure functions around them.
import type {
  ChatStateV2, ConversationV2, HomePayloadV2, MediaKind, MessageV2, Poll, PostcardDesign, Reaction, ReplyPreviewV2, UserV2,
} from '@pigeon/shared';

type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Everything about a chat except its messages. Still discriminated on `kind`. */
export type ChatInfo = OmitEach<ChatStateV2, 'messages' | 'hasMore' | 'firstUnreadId'>;

export type PendingState = {
  clientId: string; state: 'sending' | 'failed'; errorCode: string | null;
  /** Not on disk: closing the app before it is sent would lose it. Say so under the bubble. */
  unsaved: boolean;
};

/** A message on screen. `key` stays the same from "sending" to "sent", so rows never remount. */
export type ChatMessage = MessageV2 & { key: string; pending: PendingState | null };

export type LocalFile = {
  uri: string; mime: string; name: string; sizeBytes?: number;
  width?: number; height?: number; durationMs?: number;
  /** JPEG preview made on the device, for images and videos. */
  thumbUri?: string;
};

/** What the composer hands to the outbox. */
export type OutgoingMessage = {
  content?: string;
  sticker?: string;
  mentions?: number[];
  replyTo?: MessageV2 | null;
  poll?: { question: string; options: string[]; multiple: boolean };
  postcard?: { design: PostcardDesign; flightSeconds: number };
  attachment?: LocalFile & { kind: MediaKind | 'voice' };
};

export type OutboxAttachment = Omit<LocalFile, 'uri' | 'thumbUri'> & {
  kind: MediaKind | 'voice'; ref: string; thumbRef: string | null;
  /** Local addresses for the preview; rebuilt after a restart. */
  uri: string | null; thumbUri: string | null;
  mediaId: number | null;
};

export type OutboxEntry = {
  clientId: string; seq: number; chatId: number; createdAt: string;
  content: string; sticker: string | null; mentions: number[];
  replyTo: ReplyPreviewV2 | null;
  poll: OutgoingMessage['poll'] | null;
  postcard: OutgoingMessage['postcard'] | null;
  attachment: OutboxAttachment | null;
  state: 'sending' | 'failed'; errorCode: string | null; attempts: number;
  /** Answers like "busy" from a server that could be reached. Being offline does not count. */
  busy?: number;
  /** When the first of them came. */
  busySince?: number;
  /** The file has already been sent a second time. */
  reuploaded?: boolean;
  unsaved?: boolean;
};

export type Draft = { text: string; replyToId: number | null };
export type Presence = { online: boolean; lastSeenAt: string | null };

/** Unique per message, short enough for the server's 40 characters. */
export function newClientId(now: number = Date.now()): string {
  const random = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${now.toString(36)}-${random()}${random()}`;
}

export function replyPreview(message: MessageV2): ReplyPreviewV2 {
  return {
    id: message.id, userId: message.userId, content: message.poll?.question ?? message.content, sticker: message.sticker,
    voice: Boolean(message.voice), deleted: Boolean(message.deletedAt),
    mediaKind: message.media?.kind ?? null, authorKind: message.authorKind,
    authorName: message.author ? displayName(message.author) : null,
  };
}

/** Fills fields an older cache or server may leave out, and adds the row key. */
export function toChatMessage(message: MessageV2, key?: string): ChatMessage {
  return {
    ...message,
    authorKind: message.authorKind ?? (message.userId === null ? 'pigeon' : 'user'),
    author: message.author ?? null, clientId: message.clientId ?? null, media: message.media ?? null,
    poll: message.poll ?? null, postcard: message.postcard ?? null, system: message.system ?? null,
    mentions: message.mentions ?? [],
    key: key ?? (message.clientId ? `c${message.clientId}` : `m${message.id}`),
    pending: null,
  };
}

/** The bubble shown while an outbox entry waits. Negative ids never clash with the server's. */
export function pendingMessage(entry: OutboxEntry, me: UserV2 | null): ChatMessage {
  const file = entry.attachment;
  const poll: Poll | null = entry.poll
    ? {
      question: entry.poll.question, multiple: entry.poll.multiple, closed: false, totalVoters: 0,
      options: entry.poll.options.map((text) => ({ text, votes: 0, mine: false, voterIds: [] })),
    }
    : null;
  return {
    id: -entry.seq, chatId: entry.chatId, userId: me?.id ?? null, authorKind: 'user', author: me,
    clientId: entry.clientId, key: `c${entry.clientId}`,
    content: entry.content, sticker: entry.sticker, forwarded: false, linkPreview: null,
    voice: file?.kind === 'voice'
      ? { mediaId: -entry.seq, durationMs: file.durationMs ?? 0, mime: file.mime, url: file.uri ?? '' }
      : null,
    media: file && file.kind !== 'voice'
      ? {
        mediaId: -entry.seq, kind: file.kind, mime: file.mime, sizeBytes: file.sizeBytes ?? 0, url: file.uri ?? '',
        thumbUrl: file.thumbUri, width: file.width ?? null, height: file.height ?? null,
        durationMs: file.durationMs ?? 0, fileName: file.name,
      }
      : null,
    poll,
    postcard: entry.postcard
      ? {
        design: entry.postcard.design, departsAt: entry.createdAt, landed: false, souvenir: null,
        arrivesAt: new Date(Date.parse(entry.createdAt) + entry.postcard.flightSeconds * 1000).toISOString(),
      }
      : null,
    system: null, mentions: entry.mentions, replyToId: entry.replyTo?.id ?? null, replyTo: entry.replyTo,
    reactions: [], createdAt: entry.createdAt, updatedAt: entry.createdAt, editedAt: null, deletedAt: null,
    expiresAt: null, bookmarked: false, canEdit: false, canDelete: false,
    pending: { clientId: entry.clientId, state: entry.state, errorCode: entry.errorCode, unsaved: Boolean(entry.unsaved) },
  };
}

export function displayName(user: Pick<UserV2, 'username'> & { displayName?: string | null }): string {
  return user.displayName?.trim() || user.username;
}

/** Title of any conversation, whatever its kind. */
export function chatTitle(chat: Pick<ConversationV2, 'kind' | 'partner' | 'group'>): string {
  return chat.group ? chat.group.title : chat.partner ? displayName(chat.partner) : '';
}

export function isMuted(settings: { mutedUntil: string | null }, now: number = Date.now()): boolean {
  return settings.mutedUntil !== null && Date.parse(settings.mutedUntil) > now;
}

let clockOffset = 0;
/** A phone with the wrong time would hide disappearing messages too early, or keep them. Small differences do not matter. */
export function setServerTime(now: unknown): void {
  if (typeof now !== 'number') return;
  const offset = now - Date.now();
  clockOffset = Math.abs(offset) > 30_000 ? offset : 0;
}
export const serverNow = (): number => Date.now() + clockOffset;

export function isExpired(message: { expiresAt: string | null }, now: number = serverNow()): boolean {
  return message.expiresAt !== null && Date.parse(message.expiresAt) <= now;
}

/** Pinned first, then the most recent activity. */
export function sortConversations(list: ConversationV2[]): ConversationV2[] {
  return [...list].sort((a, b) =>
    Number(b.settings.pinned) - Number(a.settings.pinned) || Date.parse(b.lastActivity) - Date.parse(a.lastActivity));
}

export function totalUnread(list: ConversationV2[], now: number = Date.now()): number {
  return list.reduce((sum, c) => (c.settings.archived || isMuted(c.settings, now) ? sum : sum + c.unread), 0);
}

export const EMPTY_HOME: HomePayloadV2 = { conversations: [], incoming: [], outgoing: [], totalUnread: 0 };

/** One reaction each: a new one replaces the old one, the same one takes it back. */
export function toggleReaction(reactions: Reaction[], emoji: string, myId: number): Reaction[] {
  const mine = reactions.find((r) => r.mine)?.emoji;
  const next = reactions
    .map((r) => (r.mine ? { ...r, mine: false, count: r.count - 1, userIds: r.userIds?.filter((id) => id !== myId) } : r))
    .filter((r) => r.count > 0);
  if (mine === emoji) return next;
  const same = next.findIndex((r) => r.emoji === emoji);
  if (same < 0) return [...next, { emoji, count: 1, mine: true, userIds: [myId] }];
  next[same] = { ...next[same], count: next[same].count + 1, mine: true, userIds: next[same].userIds && [...next[same].userIds, myId] };
  return next;
}
