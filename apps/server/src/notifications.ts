import type { Message } from '@pigeon/shared';
import { one } from './db';
import { notifyUser } from './push';
import { participantIds, type ChatRow } from './chat-service';

export async function notifyNewMessage(
  chat: ChatRow,
  message: Message,
  opts: { senderLabel: string | null; excludeUserIds?: number[] },
): Promise<void> {
  const exclude = new Set(opts.excludeUserIds ?? []);
  const isPigeon = message.userId === null;
  for (const uid of participantIds(chat)) {
    if (exclude.has(uid)) continue;
    const user = await one<{ notify_messages: boolean; notify_pigeon: boolean; locale: string }>(
      'SELECT notify_messages, notify_pigeon, locale FROM users WHERE id = $1',
      [uid],
    );
    if (!user) continue;
    if (isPigeon && !user.notify_pigeon) continue;
    if (!isPigeon && !user.notify_messages) continue;
    const body = isPigeon
      ? message.content
      : message.sticker
        ? (user.locale === 'it' ? '🕊️ Sticker del piccione' : '🕊️ Pigeon sticker')
        : message.content.length > 140
          ? `${message.content.slice(0, 137)}…`
          : message.content;
    await notifyUser(uid, chat.id, {
      title: opts.senderLabel ?? 'Pigeon',
      body,
      data: { chatId: chat.id },
    });
  }
}

export async function pigeonSenderLabel(chat: ChatRow): Promise<string> {
  const row = await one<{ name: string | null }>('SELECT name FROM pigeons WHERE chat_id = $1', [chat.id]);
  return row?.name ?? 'Piccione';
}
