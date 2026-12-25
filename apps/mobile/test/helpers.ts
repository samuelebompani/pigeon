import type { ChatStateV2, ConversationV2, HomePayloadV2, MessageV2, UserV2 } from '@pigeon/shared';
import type { AttachmentFiles } from '../src/data/outbox';

export const user = (id: number, extra: Partial<UserV2> = {}): UserV2 =>
  ({ id, username: `user${id}`, displayName: null, avatarEmoji: 'pigeon', avatarColor: 'slate', avatarUrl: null, ...extra }) as UserV2;

export const ME = user(1);
export const FRIEND = user(2);

export const message = (id: number, extra: Partial<MessageV2> = {}): MessageV2 =>
  ({
    id, chatId: 10, userId: 2, authorKind: 'user', content: `m${id}`, sticker: null, media: null, voice: null, poll: null,
    postcard: null, reactions: [], replyTo: null, mentions: [], createdAt: new Date(1_700_000_000_000 + id * 1000).toISOString(),
    editedAt: null, deletedAt: null, expiresAt: null, clientId: null, ...extra,
  }) as unknown as MessageV2;

export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => message(from + i));

export const chat = (messages: MessageV2[], extra: object = {}): ChatStateV2 =>
  ({
    chatId: 10, kind: 'direct', rawStatus: 'accepted', partner: FRIEND, partnerReadMessageId: 0, members: [], pigeon: null,
    pinned: null, disappearingSeconds: 0, settings: {}, messages, hasMore: false, firstUnreadId: null, ...extra,
  }) as unknown as ChatStateV2;

export const conversation = (chatId: number, extra: object = {}): ConversationV2 =>
  ({
    chatId, kind: 'direct', partner: user(chatId + 100), group: null, unread: 0, lastMessage: null,
    lastActivity: new Date(1_700_000_000_000 + chatId).toISOString(), pigeon: null, disappearingSeconds: 0,
    settings: { pinned: false, archived: false, mutedUntil: null, ...(extra as { settings?: object }).settings }, ...extra,
  }) as unknown as ConversationV2;

export const home = (conversations: ConversationV2[]): HomePayloadV2 =>
  ({ conversations, incoming: [], outgoing: [], totalUnread: 0 }) as unknown as HomePayloadV2;

export const noFiles: AttachmentFiles = {
  keep: async (_id, uri) => uri, resolve: async (ref) => ref, drop: async () => undefined, clear: async () => undefined,
};

export const tick = (ms = 5) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function until(check: () => boolean, what = 'something', tries = 400): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (check()) return;
    await tick(5);
  }
  throw new Error(`timed out: ${what}`);
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
