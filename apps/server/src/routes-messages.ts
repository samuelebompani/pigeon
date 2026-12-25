import { randomInt } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { GROUP_MAX_MEMBERS, MESSAGE_EDIT_WINDOW_S, POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX } from '@pigeon/shared';
import type { AppEnv } from './auth';
import {
  fetchLastMessages,
  fetchMediaMessages,
  fetchMessageById,
  fetchMessagesAfter,
  fetchMessagesBefore,
  fetchPostcards,
  getChatForUser,
  getChatRow,
  isBlockedBetween,
  searchAllMessages,
  searchMessages,
  type ChatAccess,
  type ChatRow,
  type MemberRow,
} from './chat-service';
import { exec, one, tx } from './db';
import { ApiError, badRequest, conflict, forbidden, notFound, tooMany } from './errors';
import { emitMessageUpdated, emitPinned } from './events';
import { intParam, jsonBody, loadChat, MAX_ID, parseBody, respond } from './http';
import { releaseMedia } from './media-store';
import { awayUntil, emitProgress } from './progress';
import { recordHit, withinLimit } from './ratelimit';
import { forwardMessage, queueLinkPreview, sendMessage, validateContent } from './message-service';

type LoadedMessage = {
  id: number;
  chat_id: number;
  user_id: number | null;
  author_kind: 'user' | 'pigeon' | 'system';
  sticker: string | null;
  media_id: number | null;
  media_kind: string | null;
  is_poll: boolean;
  is_postcard: boolean;
  flying: boolean;
  removed: boolean;
  created_at: Date;
  content: string;
};

function findMessage(rawId: string | undefined): Promise<LoadedMessage | null> {
  const messageId = intParam(rawId, 'chat.message_not_found');
  return one<LoadedMessage>(
    `SELECT m.id, m.chat_id, m.user_id, m.author_kind, m.sticker, m.media_id, md.kind AS media_kind, m.created_at, m.content,
            pl.message_id IS NOT NULL AS is_poll, pc.message_id IS NOT NULL AS is_postcard,
            (pc.message_id IS NOT NULL AND pc.landed_at IS NULL) AS flying,
            (m.deleted_at IS NOT NULL OR m.expired_at IS NOT NULL OR COALESCE(m.expires_at <= NOW(), FALSE)) AS removed
       FROM messages m
       LEFT JOIN media md ON md.id = m.media_id
       LEFT JOIN polls pl ON pl.message_id = m.id
       LEFT JOIN postcards pc ON pc.message_id = m.id
      WHERE m.id = $1`,
    [messageId],
  );
}

/** The message, if the user may see it: in a chat they are in, and not from before they joined. */
async function loadMessage(rawId: string | undefined, userId: number, v2: boolean): Promise<{ message: LoadedMessage } & ChatAccess> {
  const message = await findMessage(rawId);
  const gone = () => notFound('chat.message_not_found');
  if (!message) throw gone();
  const access = await getChatForUser(message.chat_id, userId).catch((err: unknown) => {
    // "chat not found" would confirm that the message exists.
    throw err instanceof ApiError ? gone() : err;
  });
  if (message.id < access.member.visible_from_id || (access.chat.kind === 'group' && !v2)) throw gone();
  return { message, ...access };
}

/** One's own message, also in a group left since (or from before coming back): what one wrote can always be taken back. */
async function loadOwnMessage(rawId: string | undefined, userId: number, v2: boolean): Promise<Awaited<ReturnType<typeof loadMessage>>> {
  try {
    return await loadMessage(rawId, userId, v2);
  } catch (err) {
    if (!v2 || !(err instanceof ApiError) || err.status !== 404) throw err;
    const message = await findMessage(rawId);
    const [chat, member] = message?.user_id === userId
      ? await Promise.all([
        getChatRow(message.chat_id),
        one<MemberRow>('SELECT * FROM chat_members WHERE chat_id = $1 AND user_id = $2', [message.chat_id, userId]),
      ])
      : [null, null];
    if (!message || !member || chat?.kind !== 'group') throw err;
    return { message, chat, member, partner: null };
  }
}

/** Every one of these is broadcast to the chat. */
function limitPerMinute(action: string, userId: number, max: number): void {
  const key = `${action}:${userId}`;
  if (!withinLimit(key, max, 60_000)) throw tooMany();
  recordHit(key);
}
const EDITS_PER_MINUTE = 30;
const REACTIONS_PER_MINUTE = 60; // votes included
/** The app searches while one types, so slow typing takes a few. */
const SEARCHES_PER_MINUTE = 30;

async function assertNotBlocked(chat: ChatRow): Promise<void> {
  if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw conflict('chat.blocked');
}

function assertNotRemoved(message: LoadedMessage): void {
  if (message.removed) throw conflict('chat.message_deleted');
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
// The `v` flag needs ES2024 syntax, which the compiler target does not have yet.
const EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');

/** Exactly one emoji, in its canonical colourful form; null for anything else. */
export function normalizeEmoji(raw: string): string | null {
  if (raw.length > 32 || [...segmenter.segment(raw)].length !== 1) return null;
  if (EMOJI.test(raw)) return raw;
  const colourful = `${raw}\uFE0F`; // some keyboards send ❤ without its variation selector
  return EMOJI.test(colourful) ? colourful : null;
}

const cursor = (value: string | undefined): number | null => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const clientIdSchema = z.string().regex(/^[\w-]{8,40}$/);

const pollSchema = z.object({
  question: z.string().trim().min(1).max(POLL_QUESTION_MAX),
  options: z.array(z.string().trim().min(1).max(POLL_OPTION_MAX)).min(2).max(POLL_MAX_OPTIONS)
    .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, 'options must differ'),
  multiple: z.boolean().optional(),
});

const sendSchema = z.object({
  clientId: clientIdSchema.optional(),
  content: z.string().optional(),
  sticker: z.string().nullable().optional(),
  voiceId: z.number().int().positive().optional(),
  mediaId: z.number().int().positive().optional(),
  replyToId: z.number().int().positive().nullable().optional(),
  mentions: z.array(z.number().int().positive().max(MAX_ID)).max(GROUP_MAX_MEMBERS).optional(),
  poll: pollSchema.optional(),
  postcard: z.unknown().optional(),
});

export function registerMessageRoutes(api: Hono<AppEnv>): void {
  // --- Reading ------------------------------------------------------------------

  api.get('/api/chats/:id/messages', async (c) => {
    const user = c.get('user');
    const { chat } = await loadChat(c);
    const after = cursor(c.req.query('after'));
    const before = cursor(c.req.query('before'));
    if (after) return respond(c, await fetchMessagesAfter(chat.id, user.id, after));
    if (before) return respond(c, await fetchMessagesBefore(chat.id, user.id, before, c.req.query('limit') === '200' ? 200 : 50));
    return respond(c, await fetchLastMessages(chat.id, user.id, 50));
  });

  const searchTerm = (raw: string | undefined): string => {
    const q = (raw ?? '').trim();
    if (q.length > 100 || q.includes('\0')) throw badRequest('validation.invalid');
    return q;
  };

  api.get('/api/search/messages', async (c) => {
    const q = searchTerm(c.req.query('q'));
    if (q !== '') limitPerMinute('search', c.get('user').id, SEARCHES_PER_MINUTE);
    return respond(c, { results: q === '' ? [] : await searchAllMessages(c.get('user').id, q, c.get('v2')) });
  });

  api.get('/api/chats/:id/search', async (c) => {
    const { chat } = await loadChat(c);
    const q = searchTerm(c.req.query('q'));
    if (q !== '') limitPerMinute('search', c.get('user').id, SEARCHES_PER_MINUTE);
    return respond(c, { results: q === '' ? [] : await searchMessages(chat.id, c.get('user').id, q) });
  });

  const GALLERY_KINDS = ['image', 'video', 'file', 'voice'];

  api.get('/api/chats/:id/media', async (c) => {
    const { chat } = await loadChat(c);
    const kind = c.req.query('kind');
    const before = cursor(c.req.query('before')) ?? Number.MAX_SAFE_INTEGER;
    if (kind === 'postcard') return respond(c, await fetchPostcards(chat.id, c.get('user').id, before));
    if (kind !== undefined && !GALLERY_KINDS.includes(kind)) throw badRequest('validation.invalid', 'kind');
    const kinds = kind ? [kind] : ['image', 'video'];
    return respond(c, await fetchMediaMessages(chat.id, c.get('user').id, kinds, before));
  });

  // --- Sending --------------------------------------------------------------------

  api.post('/api/chats/:id/messages', async (c) => {
    const access = await loadChat(c);
    const body = parseBody(sendSchema, await jsonBody(c));
    const { message, created } = await sendMessage(c.get('user'), access, body);
    return respond(c, { message }, created ? 201 : 200);
  });

  const forwardSchema = z.object({ toChatId: z.number().int().positive().max(MAX_ID), clientId: clientIdSchema.optional() });

  api.post('/api/messages/:id/forward', async (c) => {
    const user = c.get('user');
    const body = parseBody(forwardSchema, await jsonBody(c));
    const { message, chat } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    assertNotRemoved(message);
    await assertNotBlocked(chat);
    if (message.flying) throw conflict('postcard.in_flight');
    // A poll belongs to the people it was asked to, and "X joined" means nothing elsewhere.
    if (message.is_poll || message.author_kind === 'system') throw badRequest('chat.forward_unsupported');

    const target = await getChatForUser(body.toChatId, user.id);
    if (target.chat.kind === 'group' && !c.get('v2')) throw notFound('chat.not_found');
    if (target.chat.status !== 'accepted') throw conflict('chat.not_accepted');
    await assertNotBlocked(target.chat);
    if (target.chat.id === chat.id) throw badRequest('chat.forward_same_chat');

    const result = await forwardMessage(user, target.chat, message, body.clientId);
    return respond(c, { message: result.message }, result.created ? 201 : 200);
  });

  // --- Editing and deleting -----------------------------------------------------------

  api.patch('/api/messages/:id', async (c) => {
    const user = c.get('user');
    const body = parseBody(z.object({ content: z.string() }), await jsonBody(c));
    limitPerMinute('edit', user.id, EDITS_PER_MINUTE);
    const { message, chat } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    if (message.user_id !== user.id) throw forbidden('chat.not_own_message');
    await assertNotBlocked(chat);
    assertNotRemoved(message);
    if (message.sticker) throw badRequest('chat.sticker_edit');
    if (message.media_kind === 'voice' || message.is_poll || message.is_postcard) throw badRequest('chat.media_edit');
    // Only a caption may be emptied: a text message without text would be nothing at all.
    const content = message.media_id !== null && body.content.trim() === '' ? '' : validateContent(body.content);
    if (Date.now() - new Date(message.created_at).getTime() > MESSAGE_EDIT_WINDOW_S * 1000) throw badRequest('chat.edit_window');
    await exec(
      'UPDATE messages SET content = $1, edited_at = NOW(), updated_at = NOW(), link_preview = NULL WHERE id = $2 AND deleted_at IS NULL',
      [content, message.id],
    );
    await emitMessageUpdated(chat, message.id);
    queueLinkPreview(chat, message.id, content);
    return respond(c, { message: await fetchMessageById(message.id, user.id) });
  });

  // Allowed even when blocked or after leaving the group: taking back one's own words is always possible.
  api.delete('/api/messages/:id', async (c) => {
    const user = c.get('user');
    const { message, chat, member } = await loadOwnMessage(c.req.param('id'), user.id, c.get('v2'));
    if (message.user_id !== user.id) throw forbidden('chat.not_own_message');
    assertNotRemoved(message);
    const unpinned = await tx(async (client) => {
      await client.query(
        `UPDATE messages SET content = '', sticker = NULL, media_id = NULL, link_preview = NULL, mentions = '{}',
                deleted_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [message.id],
      );
      await client.query('DELETE FROM polls WHERE message_id = $1', [message.id]);
      await client.query('DELETE FROM postcards WHERE message_id = $1', [message.id]);
      return (await client.query('DELETE FROM chat_pins WHERE message_id = $1', [message.id])).rowCount;
    });
    await releaseMedia([message.media_id]);
    await emitMessageUpdated(chat, message.id);
    if (unpinned) await emitPinned(chat);
    // A card taken back in mid-air brings the pigeon home.
    if (message.flying) await emitProgress(chat.id);
    const deleted = await fetchMessageById(message.id, user.id);
    // Whoever left does not get to read what others may have changed since.
    return respond(c, { message: deleted && member.left_at ? { ...deleted, replyTo: null } : deleted });
  });

  // --- Reactions, bookmarks, polls --------------------------------------------------------

  api.post('/api/messages/:id/reactions', async (c) => {
    const user = c.get('user');
    const body = parseBody(z.object({ emoji: z.string() }), await jsonBody(c));
    const emoji = normalizeEmoji(body.emoji);
    if (!emoji) throw badRequest('chat.reaction_invalid');
    limitPerMinute('react', user.id, REACTIONS_PER_MINUTE);
    const { message, chat } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    await assertNotBlocked(chat);
    assertNotRemoved(message);
    // The same emoji again takes it back; another one replaces it.
    const removed = await exec('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3', [message.id, user.id, emoji]);
    if (removed.rowCount === 0) {
      await exec(
        `INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
         ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = NOW()`,
        [message.id, user.id, emoji],
      );
    }
    await exec('UPDATE messages SET updated_at = NOW() WHERE id = $1', [message.id]);
    await emitMessageUpdated(chat, message.id);
    return respond(c, { message: await fetchMessageById(message.id, user.id) });
  });

  api.post('/api/messages/:id/bookmark', async (c) => {
    const user = c.get('user');
    const { message } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    assertNotRemoved(message);
    const removed = await exec('DELETE FROM message_bookmarks WHERE user_id = $1 AND message_id = $2', [user.id, message.id]);
    const bookmarked = removed.rowCount === 0;
    if (bookmarked) await exec('INSERT INTO message_bookmarks (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, message.id]);
    return respond(c, { bookmarked, message: await fetchMessageById(message.id, user.id) });
  });

  api.post('/api/messages/:id/vote', async (c) => {
    const user = c.get('user');
    const body = parseBody(z.object({ options: z.array(z.number().int().nonnegative()).max(POLL_MAX_OPTIONS) }), await jsonBody(c));
    limitPerMinute('react', user.id, REACTIONS_PER_MINUTE);
    const { message, chat } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    await assertNotBlocked(chat);
    assertNotRemoved(message);
    const chosen = [...new Set(body.options)];
    await tx(async (client) => {
      const { rows: [poll] } = await client.query<{ count: number; multiple: boolean; closed_at: Date | null }>(
        'SELECT jsonb_array_length(options) AS count, multiple, closed_at FROM polls WHERE message_id = $1 FOR UPDATE',
        [message.id],
      );
      if (!poll) throw badRequest('poll.not_found');
      if (poll.closed_at) throw conflict('poll.closed');
      if (chosen.some((index) => index >= poll.count) || (!poll.multiple && chosen.length > 1)) throw badRequest('poll.invalid_vote');
      await client.query('DELETE FROM poll_votes WHERE message_id = $1 AND user_id = $2', [message.id, user.id]);
      await client.query(
        'INSERT INTO poll_votes (message_id, user_id, option_index) SELECT $1, $2, unnest($3::smallint[])',
        [message.id, user.id, chosen],
      );
    });
    await emitMessageUpdated(chat, message.id);
    return respond(c, { message: await fetchMessageById(message.id, user.id) });
  });

  // For people who cannot decide: the pigeon's beak lands on one of the most voted answers. Once, and it is not a vote.
  api.post('/api/messages/:id/poll/peck', async (c) => {
    const user = c.get('user');
    limitPerMinute('react', user.id, REACTIONS_PER_MINUTE);
    const { message, chat } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    await assertNotBlocked(chat);
    assertNotRemoved(message);
    await tx(async (client) => {
      const { rows: [poll] } = await client.query<{ count: number; closed_at: Date | null; pigeon_pick: number | null }>(
        'SELECT jsonb_array_length(options) AS count, closed_at, pigeon_pick FROM polls WHERE message_id = $1 FOR UPDATE',
        [message.id],
      );
      if (!poll) throw badRequest('poll.not_found');
      if (poll.pigeon_pick !== null) return; // somebody else was quicker: everybody sees the same answer
      if (poll.closed_at) throw conflict('poll.closed');
      const { rowCount } = await client.query("SELECT 1 FROM pigeons WHERE chat_id = $1 AND status = 'active'", [chat.id]);
      if (!rowCount) throw conflict('pigeon.conflict_no_active');
      if (await awayUntil(client, chat.id)) throw conflict('pigeon.away');
      const { rows } = await client.query<{ option_index: number; n: number }>(
        'SELECT option_index, COUNT(*)::int AS n FROM poll_votes WHERE message_id = $1 GROUP BY option_index', [message.id]);
      const votes = Array.from({ length: poll.count }, (_, i) => rows.find((r) => r.option_index === i)?.n ?? 0);
      const best = votes.flatMap((n, i) => (n === Math.max(...votes) ? [i] : []));
      await client.query('UPDATE polls SET pigeon_pick = $2 WHERE message_id = $1', [message.id, best[randomInt(best.length)]]);
    });
    await emitMessageUpdated(chat, message.id);
    return respond(c, { message: await fetchMessageById(message.id, user.id) });
  });

  api.post('/api/messages/:id/poll/close', async (c) => {
    const user = c.get('user');
    const { message, chat, member } = await loadMessage(c.req.param('id'), user.id, c.get('v2'));
    assertNotRemoved(message);
    if (!message.is_poll) throw badRequest('poll.not_found');
    const isAdmin = chat.kind === 'group' && member.role !== 'member';
    if (message.user_id !== user.id && !isAdmin) throw forbidden('chat.not_own_message');
    await exec('UPDATE polls SET closed_at = COALESCE(closed_at, NOW()) WHERE message_id = $1', [message.id]);
    await emitMessageUpdated(chat, message.id);
    return respond(c, { message: await fetchMessageById(message.id, user.id) });
  });
}
