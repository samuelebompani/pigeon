import type { MessageSender, MessageV2 } from '@pigeon/shared';
import { displayNameOf } from './auth';
import {
  fetchMessageForViewers,
  getChatRow,
  getPigeonRequest,
  getPigeonRow,
  memberIds,
  pigeonPayload,
  type ChatRow,
} from './chat-service';
import { one, query } from './db';
import { isOnline, sendToUser, sendToUsers, type AnyEvent } from './realtime';

// Messages carry viewer-specific fields (mine on reactions, bookmarked, canEdit, signed URLs),
// so every recipient gets their own copy. Only people who are connected cost anything.

const optsFor = (chat: ChatRow) => ({ v2Only: chat.kind !== 'direct' });

async function onlineMembers(chatId: number): Promise<number[]> {
  return (await memberIds(chatId)).filter(isOnline);
}

async function resolveSender(chat: ChatRow, message: MessageV2): Promise<MessageSender> {
  if (message.author) {
    return {
      name: displayNameOf({ username: message.author.username, display_name: message.author.displayName }),
      isPigeon: false,
      avatarEmoji: message.author.avatarEmoji,
      avatarColor: message.author.avatarColor,
    };
  }
  const pigeon = message.authorKind === 'pigeon'
    ? await one<{ name: string | null }>('SELECT name FROM pigeons WHERE chat_id = $1', [chat.id])
    : null;
  return {
    name: message.authorKind === 'pigeon' ? (pigeon?.name ?? 'Piccione') : (chat.title ?? 'Pigeon'),
    isPigeon: message.authorKind === 'pigeon',
    avatarEmoji: 'pigeon',
    avatarColor: 'amber',
  };
}

export async function emitMessageNew(chat: ChatRow, messageId: number): Promise<void> {
  const views = await fetchMessageForViewers(messageId, await onlineMembers(chat.id));
  let sender: MessageSender | null = null;
  for (const [uid, message] of views) {
    sender ??= await resolveSender(chat, message);
    sendToUser(uid, { type: 'message:new', chatId: chat.id, message, sender }, optsFor(chat));
  }
}

export async function emitMessageUpdated(chat: ChatRow, messageId: number): Promise<void> {
  const views = await fetchMessageForViewers(messageId, await onlineMembers(chat.id));
  for (const [uid, message] of views) {
    sendToUser(uid, { type: 'message:updated', chatId: chat.id, message }, optsFor(chat));
  }
}

export async function emitMessageRemoved(chat: ChatRow, messageId: number): Promise<void> {
  sendToUsers(await memberIds(chat.id), { type: 'message:removed', chatId: chat.id, messageId }, optsFor(chat));
}

export async function emitPigeon(chat: ChatRow): Promise<void> {
  const [row, pending, members] = await Promise.all([
    getPigeonRow(chat.id),
    getPigeonRequest(chat.id),
    onlineMembers(chat.id),
  ]);
  for (const uid of members) {
    sendToUser(uid, { type: 'pigeon:updated', chatId: chat.id, pigeon: pigeonPayload(row, pending, uid) }, optsFor(chat));
  }
}

export async function emitPinned(chat: ChatRow): Promise<void> {
  const [pin, members] = await Promise.all([
    one<{ message_id: number }>('SELECT message_id FROM chat_pins WHERE chat_id = $1', [chat.id]),
    onlineMembers(chat.id),
  ]);
  const views = pin ? await fetchMessageForViewers(pin.message_id, members) : new Map<number, MessageV2>();
  for (const uid of members) {
    sendToUser(uid, { type: 'chat:pinned', chatId: chat.id, pinned: views.get(uid) ?? null }, optsFor(chat));
  }
}

/** Pass `userIds` when the chat (and with it its members) may already be gone. */
export async function emitChatUpdated(chat: ChatRow, userIds?: number[]): Promise<void> {
  sendToUsers(userIds ?? (await memberIds(chat.id)), { type: 'chat:updated', chatId: chat.id }, optsFor(chat));
}

export async function emitDisappearing(chat: ChatRow, seconds: number): Promise<void> {
  sendToUsers(await memberIds(chat.id), { type: 'chat:disappearing', chatId: chat.id, seconds }, optsFor(chat));
}

/** Sends one identical event to every current member of the chat. */
export async function emitToChat(chatId: number, event: AnyEvent, excludeUserId?: number): Promise<void> {
  const [chat, members] = await Promise.all([getChatRow(chatId), memberIds(chatId)]);
  if (!chat) return;
  sendToUsers(members.filter((uid) => uid !== excludeUserId), event, optsFor(chat));
}

/** What somebody is doing right now (reading, typing). Not for people with a block between them, who may share a group. */
export async function emitFromMember(chatId: number, event: AnyEvent, userId: number): Promise<void> {
  const [chat, members] = await Promise.all([
    getChatRow(chatId),
    query<{ user_id: number }>(
      `SELECT cm.user_id FROM chat_members cm
        WHERE cm.chat_id = $1 AND cm.left_at IS NULL AND cm.user_id <> $2
          AND NOT EXISTS (SELECT 1 FROM blocks b
                WHERE (b.blocker_id = $2 AND b.blocked_id = cm.user_id) OR (b.blocker_id = cm.user_id AND b.blocked_id = $2))`,
      [chatId, userId],
    ),
  ]);
  if (chat) sendToUsers(members.map((m) => m.user_id), event, optsFor(chat));
}

// --- Presence -----------------------------------------------------------------

/** People allowed to know when `userId` is around: whoever shares an open chat and is not blocked. */
async function presenceAudience(userId: number): Promise<number[]> {
  const rows = await query<{ user_id: number }>(
    `SELECT DISTINCT other.user_id
       FROM chat_members mine
       JOIN chats c ON c.id = mine.chat_id AND c.status = 'accepted'
       JOIN chat_members other ON other.chat_id = mine.chat_id AND other.left_at IS NULL AND other.user_id <> $1
      WHERE mine.user_id = $1 AND mine.left_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM blocks b
              WHERE (b.blocker_id = $1 AND b.blocked_id = other.user_id)
                 OR (b.blocker_id = other.user_id AND b.blocked_id = $1))`,
    [userId],
  );
  return rows.map((row) => row.user_id);
}

/** `force` announces "offline" for somebody who has just switched presence off. */
export async function emitPresence(userId: number, online: boolean, force = false): Promise<void> {
  const user = await one<{ show_last_seen: boolean }>('SELECT show_last_seen FROM users WHERE id = $1', [userId]);
  if (!user || (!user.show_last_seen && !force)) return;
  const audience = (await presenceAudience(userId)).filter(isOnline);
  const lastSeenAt = user.show_last_seen ? new Date().toISOString() : null;
  sendToUsers(audience, { type: 'presence', userId, online: online && user.show_last_seen, lastSeenAt });
}
