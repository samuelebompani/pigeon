import { normalizeAvatarId, type Message, type MessageSender, type PigeonState } from '@pigeon/shared';
import { one } from './db';
import { sendToUser } from './realtime';
import {
  fetchMessageById,
  fetchPinnedMessage,
  getPigeonRequest,
  getPigeonRow,
  participantIds,
  pigeonPayload,
  type ChatRow,
} from './chat-service';

// Every event is personalised per recipient, because messages carry
// viewer-specific fields (mine on reactions, bookmarked, canEdit, canDelete).

async function resolveSender(chat: ChatRow, message: Message): Promise<MessageSender> {
  if (message.userId === null) {
    const pigeon = await one<{ name: string | null }>('SELECT name FROM pigeons WHERE chat_id = $1', [chat.id]);
    return { name: pigeon?.name ?? 'Piccione', isPigeon: true, avatarEmoji: 'pigeon', avatarColor: 'amber' };
  }
  const user = await one<{ username: string; avatar_emoji: string; avatar_color: string }>(
    'SELECT username, avatar_emoji, avatar_color FROM users WHERE id = $1',
    [message.userId],
  );
  return {
    name: user?.username ?? '',
    isPigeon: false,
    avatarEmoji: normalizeAvatarId(user?.avatar_emoji),
    avatarColor: user?.avatar_color ?? 'amber',
  };
}

export async function emitMessageNew(chat: ChatRow, messageId: number): Promise<void> {
  let sender: MessageSender | null = null;
  for (const uid of participantIds(chat)) {
    const message = await fetchMessageById(messageId, uid);
    if (!message) continue;
    if (!sender) sender = await resolveSender(chat, message);
    sendToUser(uid, { type: 'message:new', chatId: chat.id, message, sender });
  }
}

export async function emitMessageUpdated(chat: ChatRow, messageId: number): Promise<void> {
  for (const uid of participantIds(chat)) {
    const message = await fetchMessageById(messageId, uid);
    if (message) sendToUser(uid, { type: 'message:updated', chatId: chat.id, message });
  }
}

export function emitMessageRemoved(chat: ChatRow, messageId: number): void {
  for (const uid of participantIds(chat)) {
    sendToUser(uid, { type: 'message:removed', chatId: chat.id, messageId });
  }
}

export async function emitPigeon(chat: ChatRow): Promise<void> {
  const [row, pending] = await Promise.all([getPigeonRow(chat.id), getPigeonRequest(chat.id)]);
  for (const uid of participantIds(chat)) {
    const pigeon: PigeonState | null = pigeonPayload(row, pending, uid);
    sendToUser(uid, { type: 'pigeon:updated', chatId: chat.id, pigeon });
  }
}

export async function emitPinned(chat: ChatRow): Promise<void> {
  for (const uid of participantIds(chat)) {
    const pinned: Message | null = await fetchPinnedMessage(chat.id, uid);
    sendToUser(uid, { type: 'chat:pinned', chatId: chat.id, pinned });
  }
}

export function emitChatUpdated(chat: ChatRow): void {
  for (const uid of participantIds(chat)) {
    sendToUser(uid, { type: 'chat:updated', chatId: chat.id });
  }
}

export function emitDisappearing(chat: ChatRow, seconds: number): void {
  for (const uid of participantIds(chat)) {
    sendToUser(uid, { type: 'chat:disappearing', chatId: chat.id, seconds });
  }
}
