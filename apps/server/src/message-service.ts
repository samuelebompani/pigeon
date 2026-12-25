import type pg from 'pg';
import {
  MESSAGE_MAX_CHARS,
  MESSAGE_MAX_PER_10S,
  MESSAGE_MAX_PER_DAY,
  MESSAGE_MAX_PER_HOUR,
  MESSAGE_STICKERS,
  NEW_ACCOUNT_AGE_S,
  NEW_ACCOUNT_MESSAGES_PER_HOUR,
  type MessageV2,
  type SystemEvent,
} from '@pigeon/shared';
import { displayNameOf, type UserRow } from './auth';
import {
  countWrittenMessages,
  fetchMessageById,
  isBlockedBetween,
  sendDeniedReason,
  type ChatAccess,
  type ChatRow,
} from './chat-service';
import { exec, one, tx } from './db';
import { badRequest, conflict, notFound, tooMany } from './errors';
import { emitMessageNew, emitMessageUpdated } from './events';
import { extractFirstUrl, fetchLinkPreview } from './link-preview';
import { notifyNewMessage } from './notifications';
import { insertPostcard, parsePostcard } from './postcards';
import { onUserMessage, publishActivity, type ActivityResult } from './progress';
import { recordHit, withinLimit } from './ratelimit';

export type SendInput = {
  clientId?: string;
  content?: string;
  sticker?: string | null;
  voiceId?: number;
  mediaId?: number;
  replyToId?: number | null;
  mentions?: number[];
  poll?: { question: string; options: string[]; multiple?: boolean };
  postcard?: unknown;
};

export function validateContent(content: string): string {
  const trimmed = content.trim();
  if (trimmed.length === 0) throw badRequest('chat.message_invalid', 'Message is empty');
  if (trimmed.length > MESSAGE_MAX_CHARS) throw badRequest('chat.message_too_long');
  return trimmed;
}

/** Checks the anti-spam limits and counts the message at once, so parallel sends cannot slip through. */
/** `count: false` only asks, for what has to happen before the message. */
export function consumeMessageLimits(user: UserRow, count = true): void {
  const isNewAccount = Date.now() - new Date(user.created_at).getTime() < NEW_ACCOUNT_AGE_S * 1000;
  const checks: Array<[string, number, number]> = [
    [`msg10s:${user.id}`, MESSAGE_MAX_PER_10S, 10_000],
    [`msghour:${user.id}`, isNewAccount ? NEW_ACCOUNT_MESSAGES_PER_HOUR : MESSAGE_MAX_PER_HOUR, 3600_000],
    [`msgday:${user.id}`, MESSAGE_MAX_PER_DAY, 86400_000],
  ];
  if (checks.some(([key, limit, windowMs]) => !withinLimit(key, limit, windowMs))) throw tooMany('chat.rate_limited');
  if (count) for (const [key] of checks) recordHit(key);
}

type NewMessage = {
  content?: string;
  sticker?: string | null;
  mediaId?: number | null;
  replyToId?: number | null;
  forwarded?: boolean;
  clientId?: string | null;
  mentions?: number[];
};

export async function insertUserMessage(client: pg.PoolClient, chat: ChatRow, userId: number, message: NewMessage): Promise<number> {
  // Read the timer here: the copy loaded with the request may be out of date.
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, content, sticker, media_id, reply_to_id, forwarded, client_id, mentions, expires_at)
     SELECT c.id, $2, 'user', $3, $4, $5, $6, $7, $8, $9,
            CASE WHEN c.disappearing_seconds > 0 THEN NOW() + make_interval(secs => c.disappearing_seconds) END
       FROM chats c WHERE c.id = $1
     RETURNING id`,
    [chat.id, userId, message.content ?? '', message.sticker ?? null, message.mediaId ?? null, message.replyToId ?? null,
      message.forwarded ?? false, message.clientId ?? null, message.mentions ?? []],
  );
  if (!rows[0]) throw notFound('chat.not_found');
  return rows[0].id;
}

/** The people an event is about. Their ids are stored too, so that a deleted account can be taken out of the text. */
export function peopleIn(people: Array<{ id: number; username: string; display_name: string | null }>) {
  const targets = people.map((person) => ({ id: person.id, name: displayNameOf(person) }));
  return { targetName: targets.map((target) => target.name).join(', '), targets };
}

export async function insertSystemMessage(client: pg.PoolClient, chatId: number, event: SystemEvent): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, system_event, expires_at)
     SELECT c.id, NULL, 'system', $2,
            CASE WHEN c.disappearing_seconds > 0 THEN NOW() + make_interval(secs => c.disappearing_seconds) END
       FROM chats c WHERE c.id = $1
     RETURNING id`,
    [chatId, JSON.stringify(event)],
  );
  return rows[0].id;
}

const FIND_CLIENT_ID = 'SELECT id, chat_id FROM messages WHERE user_id = $1 AND client_id = $2';

/** Runs `insert` unless this user already sent a message with the same clientId. */
async function insertOnce(
  user: UserRow,
  chat: ChatRow,
  clientId: string | undefined,
  insert: (client: pg.PoolClient) => Promise<number>,
): Promise<{ id: number; created: boolean }> {
  return tx(async (client) => {
    if (clientId) {
      // Two copies of the same retry wait for each other here, before touching anything else.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`send:${user.id}:${clientId}`]);
      const { rows } = await client.query<{ id: number; chat_id: number }>(FIND_CLIENT_ID, [user.id, clientId]);
      if (rows[0]) {
        if (rows[0].chat_id !== chat.id) throw conflict('chat.message_invalid', 'clientId already used in another chat');
        return { id: rows[0].id, created: false };
      }
    }
    // Same lock order as removing a member (chat, then member), or the two could deadlock.
    // A pending chat takes one message at a time: only the first may go through.
    await client.query(`SELECT 1 FROM chats WHERE id = $1 FOR ${chat.status === 'pending' ? 'UPDATE' : 'KEY SHARE'}`, [chat.id]);
    // Holds off a concurrent removal from the group until this message is in.
    const member = await client.query(
      'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND left_at IS NULL FOR SHARE',
      [chat.id, user.id],
    );
    if (member.rowCount !== 1) throw notFound('chat.not_found');
    return { id: await insert(client), created: true };
  });
}

async function lockUnusedMedia(client: pg.PoolClient, mediaId: number, userId: number, kinds: string[], code: string): Promise<void> {
  const { rows } = await client.query(
    'SELECT 1 FROM media WHERE id = $1 AND user_id = $2 AND kind = ANY($3::text[]) FOR UPDATE',
    [mediaId, userId, kinds],
  );
  // One-time use: an upload can be attached to exactly one message (forwards share it).
  const used = await client.query('SELECT 1 FROM messages WHERE media_id = $1 LIMIT 1', [mediaId]);
  if (rows.length === 0 || (used.rowCount ?? 0) > 0) throw badRequest(code);
}

function kindOf(input: SendInput): 'text' | 'sticker' | 'voice' | 'media' | 'poll' | 'postcard' {
  const kinds = [
    input.sticker ? 'sticker' as const : null,
    input.voiceId !== undefined ? 'voice' as const : null,
    input.mediaId !== undefined ? 'media' as const : null,
    input.poll ? 'poll' as const : null,
    input.postcard ? 'postcard' as const : null,
  ].filter((kind) => kind !== null);
  if (kinds.length > 1) throw badRequest('chat.message_invalid', 'one attachment per message');
  return kinds[0] ?? 'text';
}

export type SendResult = { message: MessageV2; created: boolean };

export async function sendMessage(user: UserRow, { chat, partner }: ChatAccess, input: SendInput): Promise<SendResult> {
  // A retry must succeed even if the limits, the block list or the upload changed since the first try.
  if (input.clientId) {
    const existing = await one<{ id: number; chat_id: number }>(FIND_CLIENT_ID, [user.id, input.clientId]);
    if (existing?.chat_id === chat.id) return { message: await loadOwn(existing.id, user.id), created: false };
  }

  const kind = kindOf(input);
  const text = (input.content ?? '').trim();
  let content = '';
  if (kind === 'text' || kind === 'postcard' || (kind === 'media' && text !== '')) content = validateContent(text);
  else if (text !== '') throw badRequest('chat.message_invalid');
  if (kind === 'sticker' && !(MESSAGE_STICKERS as readonly string[]).includes(input.sticker ?? '')) {
    throw badRequest('chat.sticker_invalid');
  }
  const postcard = kind === 'postcard' ? parsePostcard(input.postcard) : null;

  const blocked = partner ? await isBlockedBetween(user.id, partner.id) : false;
  const writtenCount = chat.status === 'pending' ? await countWrittenMessages(chat.id) : 0;
  const denied = sendDeniedReason(chat, user.id, writtenCount, blocked);
  if (denied) throw conflict(denied);
  // The first message to a stranger is plain: no files, polls or postcards until they accept.
  if (chat.status !== 'accepted' && (kind === 'media' || kind === 'poll' || kind === 'postcard')) throw conflict('chat.not_accepted');
  consumeMessageLimits(user);

  let mediaKind: 'image' | 'video' | 'file' = 'image';
  let flight = null as ActivityResult | null;
  const { id, created } = await insertOnce(user, chat, input.clientId, async (client) => {
    if (chat.status === 'pending') {
      const { rowCount } = await client.query(
        'SELECT 1 FROM messages WHERE chat_id = $1 AND deleted_at IS NULL AND expired_at IS NULL LIMIT 1',
        [chat.id],
      );
      if ((rowCount ?? 0) > 0) throw conflict('chat.request_already_sent');
    }
    if (input.voiceId !== undefined) await lockUnusedMedia(client, input.voiceId, user.id, ['voice'], 'chat.voice_invalid');
    if (input.mediaId !== undefined) {
      await lockUnusedMedia(client, input.mediaId, user.id, ['image', 'video', 'file'], 'media.invalid');
      mediaKind = (await client.query('SELECT kind FROM media WHERE id = $1', [input.mediaId])).rows[0].kind;
    }
    if (input.replyToId) {
      const reply = await client.query(
        `SELECT 1 FROM messages m JOIN chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = $3
          WHERE m.id = $1 AND m.chat_id = $2 AND m.id >= cm.visible_from_id AND m.deleted_at IS NULL
            AND m.expired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > NOW())`,
        [input.replyToId, chat.id, user.id],
      );
      if (reply.rowCount !== 1) throw badRequest('chat.reply_not_found');
    }
    let mentions: number[] = [];
    if (input.mentions?.length && content !== '') {
      const { rows } = await client.query<{ user_id: number }>(
        'SELECT user_id FROM chat_members WHERE chat_id = $1 AND user_id = ANY($2::int[]) AND user_id <> $3 AND left_at IS NULL',
        [chat.id, input.mentions, user.id],
      );
      mentions = rows.map((row) => row.user_id);
    }
    const messageId = await insertUserMessage(client, chat, user.id, {
      content,
      sticker: input.sticker,
      mediaId: input.voiceId ?? input.mediaId,
      replyToId: input.replyToId,
      clientId: input.clientId,
      mentions,
    });
    if (input.poll) {
      await client.query('INSERT INTO polls (message_id, question, options, multiple) VALUES ($1, $2, $3, $4)', [
        messageId, input.poll.question, JSON.stringify(input.poll.options), input.poll.multiple ?? false,
      ]);
    }
    if (postcard) flight = await insertPostcard(client, messageId, postcard);
    return messageId;
  });

  const message = await loadOwn(id, user.id);
  if (created) {
    await announce(user, chat, message, { preview: kind === 'text' || kind === 'media' });
    // Always told: the nest is empty now, errand or not.
    if (flight) runInBackground('away', publishActivity({ ...flight, changed: true }));
    runInBackground('progress', onUserMessage(chat.id, user.id, kind === 'media' ? mediaKind : kind));
  }
  return { message, created };
}

export async function forwardMessage(
  user: UserRow,
  target: ChatRow,
  source: { id: number; content: string; sticker: string | null; media_id: number | null },
  clientId?: string,
): Promise<SendResult> {
  consumeMessageLimits(user);
  const { id, created } = await insertOnce(user, target, clientId, async (client) => {
    if (source.media_id !== null) {
      // Holds off releaseMedia, then looks again: the author may be deleting the original right now.
      await client.query('SELECT 1 FROM media WHERE id = $1 FOR KEY SHARE', [source.media_id]);
      const { rowCount } = await client.query(
        `SELECT 1 FROM messages m JOIN media md ON md.id = m.media_id
          WHERE m.id = $1 AND m.deleted_at IS NULL AND m.expired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > NOW())`,
        [source.id],
      );
      if (rowCount !== 1) throw conflict('chat.message_deleted');
    }
    return insertUserMessage(client, target, user.id, {
      content: source.content, sticker: source.sticker, mediaId: source.media_id, forwarded: true, clientId,
    });
  });
  const message = await loadOwn(id, user.id);
  if (created) await announce(user, target, message, { preview: true });
  return { message, created };
}

async function loadOwn(messageId: number, userId: number): Promise<MessageV2> {
  const message = await fetchMessageById(messageId, userId);
  if (!message) throw notFound('chat.message_not_found');
  return message;
}

/** Realtime first, then the slow things (push services, link cards) without holding up the sender. */
export async function announce(user: UserRow, chat: ChatRow, message: MessageV2, opts: { preview: boolean }): Promise<void> {
  await emitMessageNew(chat, message.id);
  runInBackground('push', notifyNewMessage(chat, message, { senderLabel: displayNameOf(user), excludeUserIds: [user.id] }));
  if (opts.preview) queueLinkPreview(chat, message.id, message.content);
}

export function runInBackground(label: string, work: Promise<unknown>): void {
  work.catch((err) => console.warn(`[${label}] failed:`, (err as Error).message));
}

// Cards are a nicety: a few pages at a time, and under a flood of links the rest go without.
const PREVIEWS_AT_ONCE = 4;
const PREVIEWS_WAITING = 100;
let previewsRunning = 0;
const previewQueue: Array<() => Promise<void>> = [];

function runPreview(work: () => Promise<void>): void {
  if (previewsRunning >= PREVIEWS_AT_ONCE) {
    if (previewQueue.length < PREVIEWS_WAITING) previewQueue.push(work);
    return;
  }
  previewsRunning += 1;
  runInBackground('link-preview', work().finally(() => {
    previewsRunning -= 1;
    const next = previewQueue.shift();
    if (next) runPreview(next);
  }));
}

let fetchPreview = fetchLinkPreview;
/** Tests replace the network call. */
export function setPreviewFetcher(fetcher: typeof fetchLinkPreview): void {
  fetchPreview = fetcher;
}

/** Fetches the OpenGraph card of the first URL in a message, then broadcasts the update. */
export function queueLinkPreview(chat: ChatRow, messageId: number, content: string): void {
  const url = extractFirstUrl(content);
  if (!url) return;
  runPreview(async () => {
    const preview = await fetchPreview(url);
    if (!preview) return;
    // The text may have been edited while the page was loading.
    const { rowCount } = await exec(
      `UPDATE messages SET link_preview = $1, updated_at = NOW()
        WHERE id = $2 AND content = $3 AND deleted_at IS NULL AND expired_at IS NULL`,
      [JSON.stringify(preview), messageId, content],
    );
    if (rowCount) await emitMessageUpdated(chat, messageId);
  });
}
