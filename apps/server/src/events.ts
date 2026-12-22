import type { Message, PigeonState } from '@pigeon/shared';
import { sendToUser } from './realtime';
import {
  fetchMessageById,
  fetchPinnedMessage,
  getPigeonRow,
  participantIds,
  pigeonPayload,
  type ChatRow,
} from './chat-service';

// Every event is personalised per recipient, because messages carry
// viewer-specific fields (mine on reactions, bookmarked, canEdit, canDelete).

export async function emitMessageNew(chat: ChatRow, messageId: number): Promise<void> {
  for (const uid of participantIds(chat)) {
    const message = await fetchMessageById(messageId, uid);
    if (message) sendToUser(uid, { type: 'message:new', chatId: chat.id, message });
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
  const row = await getPigeonRow(chat.id);
  for (const uid of participantIds(chat)) {
    const pigeon: PigeonState | null = pigeonPayload(row, uid);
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
