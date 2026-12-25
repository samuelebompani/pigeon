// Chat requests, chat state, and everything about a chat that is not a message.
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  DISAPPEARING_OPTIONS,
  NEW_ACCOUNT_AGE_S,
  NEW_ACCOUNT_NEW_CONTACTS_PER_DAY,
  NEW_CONTACT_MAX_PER_DAY,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  USERNAME_PATTERN,
  type ChatSettings,
} from '@pigeon/shared';
import { findUserByUsername, type AppEnv, type UserRow } from './auth';
import {
  buildChatState,
  buildHome,
  chatSettings,
  fetchPinnedMessage,
  getChatForUser,
  isBlockedBetween,
  memberIds,
  requireRole,
  searchCandidate,
  type ChatAccess,
  type ChatRow,
  type MemberRow,
} from './chat-service';
import { exec, one, tx } from './db';
import { badRequest, conflict, forbidden, notFound, tooMany } from './errors';
import { emitChatUpdated, emitDisappearing, emitPigeon, emitPinned, emitFromMember } from './events';
import { jsonBody, loadChat, MAX_ID, parseBody, respond } from './http';
import { consumeMessageLimits, sendMessage, validateContent } from './message-service';
import { releasePendingPigeon } from './pigeon-service';
import { recordHit, withinLimit } from './ratelimit';
import { sendToUser } from './realtime';
import { closeSecretChatsBetween } from './secret';

const FIND_DIRECT = "SELECT * FROM chats WHERE kind = 'direct' AND user_a_id = LEAST($1::int, $2::int) AND user_b_id = GREATEST($1::int, $2::int)";

/** Opens (or finds) the chat with somebody, within the daily quota for new contacts. */
async function openDirectChat(user: UserRow, otherId: number): Promise<{ chat: ChatRow; created: boolean }> {
  const existing = await one<ChatRow>(FIND_DIRECT, [user.id, otherId]);
  if (existing) return { chat: existing, created: false };
  const isNewAccount = Date.now() - new Date(user.created_at).getTime() < NEW_ACCOUNT_AGE_S * 1000;
  const limit = isNewAccount ? NEW_ACCOUNT_NEW_CONTACTS_PER_DAY : NEW_CONTACT_MAX_PER_DAY;
  return tx(async (client) => {
    // One at a time per person, or parallel requests would all see the same count.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`contact:${user.id}`]);
    // contact_requests rows survive cancelled requests, so the quota cannot be reset.
    const { rows: [recent] } = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contact_requests WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 day'`,
      [user.id],
    );
    if (recent.n >= limit) throw tooMany('chat.new_contact_limit');
    const { rows: [inserted] } = await client.query<ChatRow>(
      `INSERT INTO chats (user_a_id, user_b_id, status, requested_by)
       VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), 'pending', $1::int)
       ON CONFLICT (user_a_id, user_b_id) WHERE kind = 'direct' DO NOTHING
       RETURNING *`,
      [user.id, otherId],
    );
    if (inserted) {
      await client.query('INSERT INTO contact_requests (user_id) VALUES ($1)', [user.id]);
      return { chat: inserted, created: true };
    }
    const { rows: [other] } = await client.query<ChatRow>(FIND_DIRECT, [user.id, otherId]);
    return { chat: other, created: false };
  });
}

async function assertWritable({ chat }: ChatAccess): Promise<void> {
  if (chat.status !== 'accepted') throw conflict('chat.not_accepted');
  if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw conflict('chat.blocked');
}

/** Receipts and typing only travel inside an open, unblocked chat. */
async function isLive({ chat }: ChatAccess): Promise<boolean> {
  return chat.status === 'accepted' && !(await isBlockedBetween(chat.user_a_id, chat.user_b_id));
}

/** Pins and timers are announced to the whole chat. */
function limitChanges(userId: number): void {
  if (!withinLimit(`chat-change:${userId}`, 30, 60_000)) throw tooMany();
  recordHit(`chat-change:${userId}`);
}

function assertDirect(access: ChatAccess): UserRow {
  if (!access.partner) throw badRequest('chat.direct_only');
  return access.partner;
}

/** Moves the "delivered" mark forward. Returns the new value, or null when it did not move. */
async function advanceDelivered(chatId: number, userId: number, upTo: number): Promise<number | null> {
  const row = await one<{ delivered_message_id: number }>(
    `UPDATE chat_members cm SET delivered_message_id = latest.id
       FROM (SELECT MAX(id) AS id FROM messages WHERE chat_id = $1 AND id <= $3) latest
      WHERE cm.chat_id = $1 AND cm.user_id = $2 AND cm.left_at IS NULL AND latest.id > cm.delivered_message_id
      RETURNING cm.delivered_message_id`,
    [chatId, userId, upTo],
  );
  return row?.delivered_message_id ?? null;
}

async function lastRead(chatId: number, userId: number): Promise<number> {
  const row = await one<{ id: number }>('SELECT last_read_message_id AS id FROM chat_reads WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
  return row?.id ?? 0;
}

export function registerChatRoutes(api: Hono<AppEnv>): void {
  api.get('/api/home', async (c) => respond(c, await buildHome(c.get('user').id, c.get('v2'))));

  api.get('/api/users/:username', async (c) => {
    const username = c.req.param('username').trim();
    const result = USERNAME_PATTERN.test(username) ? await searchCandidate(c.get('user').id, username) : null;
    return c.json({ result });
  });

  // --- Requests -----------------------------------------------------------------

  api.post('/api/chats/request', async (c) => {
    const user = c.get('user');
    const body = parseBody(z.object({ username: z.string().trim(), content: z.string() }), await jsonBody(c));
    const content = validateContent(body.content);
    const other = await findUserByUsername(body.username);
    if (!other) throw notFound('auth.user_not_found');
    if (other.id === user.id) throw badRequest('chat.self');
    if (await isBlockedBetween(user.id, other.id)) throw forbidden('chat.blocked');

    consumeMessageLimits(user, false); // or the request would arrive without its message
    const { chat, created } = await openDirectChat(user, other.id);
    if (chat.status === 'accepted') throw conflict('chat.already_open');
    const { message } = await sendMessage(user, await getChatForUser(chat.id, user.id), { content });
    if (created) await emitChatUpdated(chat);
    return respond(c, { chatId: chat.id, message }, 201);
  });

  api.post('/api/chats/:id/accept', async (c) => {
    const user = c.get('user');
    const { chat } = await loadChat(c);
    if (chat.status !== 'pending') throw conflict('chat_request.closed');
    if (chat.requested_by === user.id) throw badRequest('chat_request.accept_own');
    if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw badRequest('chat_request.accept_blocked');
    await exec(`UPDATE chats SET status = 'accepted', accepted_at = NOW() WHERE id = $1 AND status = 'pending'`, [chat.id]);
    await emitChatUpdated(chat);
    return c.json({ ok: true });
  });

  api.post('/api/chats/:id/decline', async (c) => {
    const user = c.get('user');
    const { chat } = await loadChat(c);
    if (chat.status !== 'pending') throw conflict('chat_request.closed');
    if (chat.requested_by === user.id) throw badRequest('chat_request.decline_own');
    await exec(`UPDATE chats SET status = 'declined' WHERE id = $1 AND status = 'pending'`, [chat.id]);
    await emitChatUpdated(chat);
    return c.json({ ok: true });
  });

  api.post('/api/chats/:id/cancel', async (c) => {
    const user = c.get('user');
    const { chat } = await loadChat(c);
    if (chat.status !== 'pending') throw conflict('chat_request.closed');
    if (chat.requested_by !== user.id) throw badRequest('chat_request.cancel_only_sender');
    const members = await memberIds(chat.id); // gone together with the chat
    await exec(`DELETE FROM chats WHERE id = $1 AND status = 'pending' AND requested_by = $2`, [chat.id, user.id]);
    await emitChatUpdated(chat, members);
    return c.json({ ok: true });
  });

  // --- State ----------------------------------------------------------------------

  api.get('/api/chats/:id', async (c) => respond(c, await buildChatState(await loadChat(c), c.get('user').id)));

  const settingsSchema = z.object({
    mutedUntil: z.string().max(40).nullable().optional(),
    archived: z.boolean().optional(),
    pinned: z.boolean().optional(),
    markedUnread: z.boolean().optional(),
  });

  api.patch('/api/chats/:id/settings', async (c) => {
    const user = c.get('user');
    const { chat, member } = await loadChat(c);
    const body = parseBody(settingsSchema, await jsonBody(c));
    let mutedUntil = member.muted_until;
    if (body.mutedUntil === null) mutedUntil = null;
    else if (body.mutedUntil !== undefined) {
      mutedUntil = new Date(body.mutedUntil);
      const year = mutedUntil.getUTCFullYear();
      if (!(year >= 2000 && year < 10000)) throw badRequest('validation.invalid', 'mutedUntil');
    }
    const row = await one<MemberRow>(
      `UPDATE chat_members
          SET muted_until = $3, archived = COALESCE($4, archived),
              pinned_at = CASE WHEN $5::boolean IS NULL THEN pinned_at WHEN $5 THEN COALESCE(pinned_at, NOW()) END,
              marked_unread = COALESCE($6, marked_unread)
        WHERE chat_id = $1 AND user_id = $2 AND left_at IS NULL RETURNING *`,
      [chat.id, user.id, mutedUntil, body.archived ?? null, body.pinned ?? null, body.markedUnread ?? null],
    );
    const settings: ChatSettings = chatSettings(row ?? member);
    // Only the user's own devices: nobody else learns that they were muted.
    sendToUser(user.id, { type: 'chat:settings', chatId: chat.id, settings }, { v2Only: true });
    return c.json({ settings });
  });

  // --- Receipts and typing ------------------------------------------------------------

  api.post('/api/chats/:id/read', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const chatId = access.chat.id;
    const body = parseBody(z.object({ lastMessageId: z.number().int().nonnegative().optional() }), await jsonBody(c));
    const upTo = body.lastMessageId ?? Number.MAX_SAFE_INTEGER;
    if (access.member.marked_unread) {
      const row = await one<MemberRow>('UPDATE chat_members SET marked_unread = FALSE WHERE chat_id = $1 AND user_id = $2 RETURNING *', [chatId, user.id]);
      if (row) sendToUser(user.id, { type: 'chat:settings', chatId, settings: chatSettings(row) }, { v2Only: true });
    }
    const before = await lastRead(chatId, user.id);
    await exec(
      `INSERT INTO chat_reads (chat_id, user_id, last_read_message_id, updated_at)
       SELECT $1, $2, MAX(id), NOW() FROM messages
        WHERE chat_id = $1 AND deleted_at IS NULL AND expired_at IS NULL
          AND (expires_at IS NULL OR expires_at > NOW()) AND id <= $3
       HAVING MAX(id) IS NOT NULL
       ON CONFLICT (chat_id, user_id)
       DO UPDATE SET last_read_message_id = GREATEST(chat_reads.last_read_message_id, EXCLUDED.last_read_message_id),
                     updated_at = NOW()`,
      [chatId, user.id, upTo],
    );
    const lastReadMessageId = await lastRead(chatId, user.id);
    const deliveredMessageId = await advanceDelivered(chatId, user.id, upTo);
    const live = await isLive(access);
    if (live && deliveredMessageId !== null) {
      await emitFromMember(chatId, { type: 'chat:delivered', chatId, userId: user.id, deliveredMessageId }, user.id);
    }
    if (lastReadMessageId > before) {
      const event = { type: 'chat:read', chatId, userId: user.id, lastReadMessageId } as const;
      // The user's other devices always need it, to clear their badge.
      sendToUser(user.id, event, { v2Only: access.chat.kind === 'group' });
      if (live && user.read_receipts) await emitFromMember(chatId, event, user.id);
    }
    return c.json({ lastReadMessageId });
  });

  api.post('/api/chats/:id/delivered', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const chatId = access.chat.id;
    const body = parseBody(z.object({ lastMessageId: z.number().int().nonnegative() }), await jsonBody(c));
    const deliveredMessageId = await advanceDelivered(chatId, user.id, body.lastMessageId);
    if (deliveredMessageId !== null && (await isLive(access))) {
      await emitFromMember(chatId, { type: 'chat:delivered', chatId, userId: user.id, deliveredMessageId }, user.id);
    }
    return c.json({ ok: true });
  });

  api.post('/api/chats/:id/typing', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const body = parseBody(z.object({ typing: z.boolean() }), await jsonBody(c));
    // Too many are dropped without an error: nobody needs to know.
    const allowed = withinLimit(`typing:${user.id}`, 120, 60_000);
    if (allowed) recordHit(`typing:${user.id}`);
    if (allowed && (await isLive(access))) {
      await emitFromMember(access.chat.id, { type: 'typing', chatId: access.chat.id, userId: user.id, typing: body.typing }, user.id);
    }
    return c.json({ ok: true });
  });

  // --- Pin and disappearing messages ------------------------------------------------------

  api.post('/api/chats/:id/pin', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    await assertWritable(access);
    const body = parseBody(z.object({ messageId: z.number().int().positive() }), await jsonBody(c));
    limitChanges(user.id);
    const message = await one<{ id: number }>(
      `SELECT id FROM messages
        WHERE id = $1 AND chat_id = $2 AND id >= $3 AND author_kind <> 'system' AND deleted_at IS NULL AND expired_at IS NULL
          AND (expires_at IS NULL OR expires_at > NOW())`,
      [body.messageId, access.chat.id, access.member.visible_from_id],
    );
    if (!message) throw notFound('chat.message_not_found');
    await exec(
      `INSERT INTO chat_pins (chat_id, message_id, pinned_by) VALUES ($1, $2, $3)
       ON CONFLICT (chat_id) DO UPDATE SET message_id = EXCLUDED.message_id, pinned_by = EXCLUDED.pinned_by, created_at = NOW()`,
      [access.chat.id, message.id, user.id],
    );
    await emitPinned(access.chat);
    return respond(c, { pinned: await fetchPinnedMessage(access.chat.id, user.id) });
  });

  api.delete('/api/chats/:id/pin', async (c) => {
    const access = await loadChat(c);
    await assertWritable(access);
    limitChanges(c.get('user').id);
    await exec('DELETE FROM chat_pins WHERE chat_id = $1', [access.chat.id]);
    await emitPinned(access.chat);
    return c.json({ pinned: null });
  });

  api.post('/api/chats/:id/disappearing', async (c) => {
    const access = await loadChat(c);
    await assertWritable(access);
    // It decides how long everybody's messages live, so in a group it is up to the admins.
    if (access.chat.kind === 'group') requireRole(access.member, 'owner', 'admin');
    const body = parseBody(z.object({ seconds: z.number().int() }), await jsonBody(c));
    if (!(DISAPPEARING_OPTIONS as readonly number[]).includes(body.seconds)) throw badRequest('chat.disappearing_invalid');
    limitChanges(c.get('user').id);
    await exec('UPDATE chats SET disappearing_seconds = $1 WHERE id = $2', [body.seconds, access.chat.id]);
    await emitDisappearing(access.chat, body.seconds);
    return c.json({ disappearingSeconds: body.seconds });
  });

  // --- Safety ---------------------------------------------------------------------------

  api.post('/api/chats/:id/block', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const partner = assertDirect(access);
    await exec('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, partner.id]);
    await closeSecretChatsBetween(user.id, partner.id);
    if (await releasePendingPigeon(access.chat.id)) await emitPigeon(access.chat);
    await emitChatUpdated(access.chat);
    return c.json({ ok: true });
  });

  api.delete('/api/chats/:id/block', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const partner = assertDirect(access);
    await exec('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [user.id, partner.id]);
    await emitChatUpdated(access.chat);
    return c.json({ ok: true });
  });

  const reportSchema = z.object({
    reason: z.string(),
    details: z.string().max(REPORT_DETAILS_MAX).optional(),
    userId: z.number().int().positive().max(MAX_ID).optional(),
    messageId: z.number().int().positive().optional(),
  });

  /** Who a report is about: the author of the message, the partner, or a (past) group member. */
  async function reportedUser({ chat, partner, member }: ChatAccess, body: z.infer<typeof reportSchema>): Promise<number> {
    if (body.messageId !== undefined) {
      const message = await one<{ user_id: number | null }>(
        'SELECT user_id FROM messages WHERE id = $1 AND chat_id = $2 AND id >= $3',
        [body.messageId, chat.id, member.visible_from_id],
      );
      if (!message?.user_id) throw notFound('chat.message_not_found');
      return message.user_id;
    }
    if (partner) return partner.id;
    const target = await one<{ user_id: number }>('SELECT user_id FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chat.id, body.userId ?? 0]);
    if (!target) throw badRequest('group.member_not_found');
    return target.user_id;
  }

  api.post('/api/chats/:id/report', async (c) => {
    const user = c.get('user');
    const access = await loadChat(c);
    const body = parseBody(reportSchema, await jsonBody(c));
    if (!(REPORT_REASONS as readonly string[]).includes(body.reason)) throw badRequest('chat.report_reason_invalid');
    const reportedId = await reportedUser(access, body);
    if (reportedId === user.id) throw badRequest('chat.self');
    if (!withinLimit(`report:${user.id}`, 5, 3600_000)) throw tooMany('chat.report_rate_limited');
    recordHit(`report:${user.id}`);
    await exec(
      'INSERT INTO reports (reporter_id, reported_id, chat_id, message_id, reason, details) VALUES ($1, $2, $3, $4, $5, $6)',
      [user.id, reportedId, access.chat.id, body.messageId ?? null, body.reason, (body.details ?? '').trim()],
    );
    return c.json({ ok: true });
  });
}
