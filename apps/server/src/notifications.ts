import { pigeonVoiceLine, type MessageV2 } from '@pigeon/shared';
import type { ChatRow } from './chat-service';
import { messageLabel } from './client-version';
import { one, query } from './db';
import { notifyUsers, type PushPayload } from './push';

const BODY_MAX = 140;

/** Never contains the text of a postcard that has not landed, whoever the message was loaded for. */
export function pushBody(message: MessageV2, locale: string): string {
  if (message.postcard && !message.postcard.landed) {
    return locale === 'it' ? '💌 Il piccione è partito con una cartolina' : '💌 The pigeon took off with a postcard';
  }
  const label = messageLabel(message, locale);
  // "📷 Foto" becomes "📷 caption" when there is one.
  const text = message.authorKind === 'pigeon' && message.content !== '' ? pigeonVoiceLine(message.content, locale)
    : message.content === '' ? label : [label && label.split(' ')[0], message.content].filter(Boolean).join(' ');
  const chars = [...text];
  return chars.length > BODY_MAX ? `${chars.slice(0, BODY_MAX - 1).join('')}…` : text;
}

/** Pushes a new message to the members of its chat, following their preferences and mutes. */
export async function notifyNewMessage(
  chat: ChatRow,
  message: MessageV2,
  opts: { senderLabel: string | null; excludeUserIds?: number[] },
): Promise<void> {
  if (message.authorKind === 'system') return;
  try {
    const recipients = await query<{ user_id: number; locale: string }>(
      `SELECT cm.user_id, u.locale
         FROM chat_members cm JOIN users u ON u.id = cm.user_id
        WHERE cm.chat_id = $1 AND cm.left_at IS NULL AND cm.user_id <> ALL($2::int[])
          AND CASE WHEN $3 THEN u.notify_pigeon ELSE u.notify_messages END
          AND (cm.muted_until IS NULL OR cm.muted_until <= NOW() OR cm.user_id = ANY($4::int[]))`,
      [chat.id, opts.excludeUserIds ?? [], message.authorKind === 'pigeon', message.mentions],
    );
    const sender = opts.senderLabel ?? 'Pigeon';
    const payloads = new Map<number, PushPayload>();
    for (const { user_id: userId, locale } of recipients) {
      const body = pushBody(message, locale);
      payloads.set(userId, {
        title: chat.kind === 'group' ? (chat.title ?? 'Pigeon') : sender,
        body: chat.kind === 'group' ? `${sender}: ${body}` : body,
        data: { chatId: chat.id },
      });
    }
    await notifyUsers(payloads, chat.id);
  } catch (err) {
    console.warn('[push] failed:', (err as Error).message);
  }
}

export async function pigeonSenderLabel(chat: ChatRow): Promise<string> {
  const row = await one<{ name: string | null }>('SELECT name FROM pigeons WHERE chat_id = $1', [chat.id]);
  return row?.name ?? 'Piccione';
}
