import {
  type SecretChatInfo,
  type SecretEnvelope,
} from '@pigeon/shared';
import type pg from 'pg';
import { findUserByUsername, toUserV2, type UserRow } from './auth';
import { isBlockedBetween } from './chat-service';
import { exec, one, query, toIsoRequired, tx } from './db';
import { badRequest, conflict, forbidden, notFound, tooMany } from './errors';
import { notifyUser } from './push';
import { sendToSession, sendToUser } from './realtime';

// Relay for end-to-end encrypted chats. The server only ever handles public keys and sealed
// envelopes, and nothing in this file may log a request body.

const PUBLIC_KEY_BYTES = 32;
const NONCE_BYTES = 24;
const TAG_BYTES = 16;
/** 1000 characters of up to 4 bytes, plus the tag and generous room for framing. */
const CIPHERTEXT_MAX_BYTES = 8192;
const ENVELOPE_TTL_DAYS = 30;
const MAX_WAITING = 1000;
const MAX_OPEN_PER_PAIR = 5;
/** Same window the clients keep for skipped keys. */
const COUNTER_WINDOW = 200;
/**
 * How far above the sender's highest counter a letter may be. Honest gaps are the few letters that were refused;
 * a big jump only makes the other device work for nothing.
 */
const MAX_AHEAD = 500;
/** Requests one person can send another in 24 hours, declined and closed ones included. */
const MAX_REQUESTS_PER_DAY = 10;
const MAX_CLOSED_LISTED = 100;

type SecretRow = {
  chat_id: number;
  user_a_id: number;
  user_b_id: number;
  requested_by: number | null;
  created_at: Date;
  requester_key: string;
  accepter_key: string | null;
  requester_session: number | null;
  accepter_session: number | null;
  closed_at: Date | null;
};

type EnvelopeRow = {
  id: number; chat_id: number; sender_id: number; counter: number; nonce: string; ciphertext: string; created_at: Date;
};

const SELECT = `SELECT s.*, c.user_a_id, c.user_b_id, c.requested_by, c.created_at
  FROM secret_chats s JOIN chats c ON c.id = s.chat_id`;

/** The same rule as statusOf() !== 'closed'. */
const LIVE = `(s.closed_at IS NULL AND s.requester_session IS NOT NULL
  AND (s.accepter_key IS NULL OR s.accepter_session IS NOT NULL))`;

/** Accepts base64 or base64url, padded or not, but only the one canonical spelling of the bytes. */
export function decodedLength(value: string): number | null {
  const plain = value.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*$/.test(plain)) return null;
  const bytes = Buffer.from(plain, 'base64');
  return bytes.toString('base64').replace(/=+$/, '') === plain ? bytes.length : null;
}

function checkKey(key: string): void {
  if (key.length > 64 || decodedLength(key) !== PUBLIC_KEY_BYTES) throw badRequest('secret.key_invalid');
}

function requireSession(sessionId: number | null): number {
  if (sessionId === null) throw forbidden('secret.session_required');
  return sessionId;
}

function isMember(row: SecretRow, userId: number): boolean {
  return row.user_a_id === userId || row.user_b_id === userId;
}

function otherOf(row: SecretRow, userId: number): number {
  return row.user_a_id === userId ? row.user_b_id : row.user_a_id;
}

function sessionOf(row: SecretRow, userId: number): number | null {
  return row.requested_by === userId ? row.requester_session : row.accepter_session;
}

/** A side whose session is gone (logout, reinstall, expiry) has lost its keys, so the chat is over. */
function statusOf(row: SecretRow): SecretChatInfo['status'] {
  if (row.closed_at || row.requester_session === null) return 'closed';
  if (row.accepter_key === null) return 'pending';
  return row.accepter_session === null ? 'closed' : 'accepted';
}

function toInfo(row: SecretRow, partner: UserRow, viewerId: number, sessionId: number | null): SecretChatInfo {
  const bound = sessionOf(row, viewerId);
  return {
    chatId: row.chat_id,
    partner: toUserV2(partner, viewerId),
    status: statusOf(row),
    requestedByMe: row.requested_by === viewerId,
    requesterKey: row.requester_key,
    accepterKey: row.accepter_key,
    thisDevice: bound !== null && bound === sessionId,
    createdAt: toIsoRequired(row.created_at),
  };
}

function toEnvelope(row: EnvelopeRow): SecretEnvelope {
  return {
    id: row.id, chatId: row.chat_id, senderId: row.sender_id, counter: row.counter,
    nonce: row.nonce, ciphertext: row.ciphertext, createdAt: toIsoRequired(row.created_at),
  };
}

async function loadFor(chatId: number, userId: number): Promise<SecretRow> {
  const row = await one<SecretRow>(`${SELECT} WHERE s.chat_id = $1`, [chatId]);
  if (!row || !isMember(row, userId)) throw notFound('secret.not_found');
  return row;
}

async function infoFor(chatId: number, viewerId: number, sessionId: number | null): Promise<SecretChatInfo> {
  const row = await loadFor(chatId, viewerId);
  const partner = await one<UserRow>('SELECT * FROM users WHERE id = $1', [otherOf(row, viewerId)]);
  if (!partner) throw notFound('secret.not_found');
  return toInfo(row, partner, viewerId, sessionId);
}

/** Every device learns about the change; only the bound one is told it is "this device". */
async function emitUpdated(chatId: number): Promise<void> {
  const row = await one<SecretRow>(`${SELECT} WHERE s.chat_id = $1`, [chatId]);
  if (!row) return;
  for (const uid of [row.user_a_id, row.user_b_id]) {
    const chat = await infoFor(chatId, uid, null);
    sendToUser(uid, { type: 'secret:updated', chat });
    const bound = sessionOf(row, uid);
    if (bound !== null) sendToSession(uid, bound, { type: 'secret:updated', chat: { ...chat, thisDevice: true } });
  }
}

async function pushGeneric(userId: number, chatId: number, kind: 'letter' | 'request'): Promise<void> {
  const user = await one<{ notify_messages: boolean; locale: string }>('SELECT notify_messages, locale FROM users WHERE id = $1', [userId]);
  if (!user?.notify_messages) return;
  const it = user.locale === 'it';
  const body = kind === 'letter'
    ? (it ? 'Hai una lettera sigillata.' : 'You have a sealed letter.')
    : (it ? 'Qualcuno vuole scriverti lettere sigillate.' : 'Someone wants to send you sealed letters.');
  await notifyUser(userId, chatId, { title: 'Pigeon', body, data: { chatId, secret: true } });
}

export async function listSecretChats(userId: number, sessionId: number | null): Promise<SecretChatInfo[]> {
  // Only closed chats are cut: otherwise a contact who opens and closes many could push a live one out of sight.
  const rows = await query<SecretRow>(
    `SELECT * FROM (
       SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.live ORDER BY r.created_at DESC, r.chat_id DESC) AS place FROM (
         SELECT s.*, c.user_a_id, c.user_b_id, c.requested_by, c.created_at, ${LIVE} AS live
           FROM secret_chats s JOIN chats c ON c.id = s.chat_id
          WHERE c.user_a_id = $1 OR c.user_b_id = $1) r) p
      WHERE live OR place <= $2 ORDER BY live DESC, created_at DESC, chat_id DESC`,
    [userId, MAX_CLOSED_LISTED],
  );
  if (rows.length === 0) return [];
  const partners = await query<UserRow>('SELECT * FROM users WHERE id = ANY($1::int[])', [rows.map((r) => otherOf(r, userId))]);
  const byId = new Map(partners.map((p) => [p.id, p]));
  return rows.flatMap((row) => {
    const partner = byId.get(otherOf(row, userId));
    return partner ? [toInfo(row, partner, userId, sessionId)] : [];
  });
}

export async function requestSecretChat(me: UserRow, sessionId: number | null, username: string, publicKey: string): Promise<SecretChatInfo> {
  const session = requireSession(sessionId);
  checkKey(publicKey);
  const other = await findUserByUsername(username);
  if (!other || other.id === me.id) throw notFound('secret.user_not_found');
  if (await isBlockedBetween(me.id, other.id)) throw forbidden('chat.blocked');
  const [a, b] = me.id < other.id ? [me.id, other.id] : [other.id, me.id];
  const chatId = await tx(async (client) => {
    // Sealed letters are for people who already accepted each other; the lock keeps the limits below exact.
    const direct = await client.query(
      "SELECT id FROM chats WHERE kind = 'direct' AND user_a_id = $1 AND user_b_id = $2 AND status = 'accepted' FOR UPDATE",
      [a, b],
    );
    if (!direct.rowCount) throw forbidden('secret.contact_required');
    const { rows } = await client.query<SecretRow>(
      `${SELECT} WHERE c.user_a_id = $1 AND c.user_b_id = $2 AND s.closed_at IS NULL`,
      [a, b],
    );
    const open = rows.filter((row) => statusOf(row) !== 'closed');
    if (open.some((row) => sessionOf(row, me.id) === session)) throw conflict('secret.already_open');
    if (open.length >= MAX_OPEN_PER_PAIR) throw conflict('secret.too_many');
    const { rows: [today] } = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM chats WHERE kind = 'secret' AND user_a_id = $1 AND user_b_id = $2
          AND requested_by = $3 AND created_at > NOW() - INTERVAL '1 day'`,
      [a, b, me.id],
    );
    if (today.n >= MAX_REQUESTS_PER_DAY) throw conflict('secret.too_many');
    const { rows: [chat] } = await client.query<{ id: number }>(
      "INSERT INTO chats (kind, user_a_id, user_b_id, status, requested_by) VALUES ('secret', $1, $2, 'pending', $3) RETURNING id",
      [a, b, me.id],
    );
    await client.query(
      'INSERT INTO secret_chats (chat_id, requester_key, requester_session) VALUES ($1, $2, $3)',
      [chat.id, publicKey, session],
    );
    return chat.id;
  });
  await emitUpdated(chatId);
  await pushGeneric(other.id, chatId, 'request');
  return infoFor(chatId, me.id, session);
}

async function lockSecret(client: pg.PoolClient, chatId: number, userId: number): Promise<SecretRow> {
  const { rows } = await client.query<SecretRow>(`${SELECT} WHERE s.chat_id = $1 FOR UPDATE OF s`, [chatId]);
  if (!rows[0] || !isMember(rows[0], userId)) throw notFound('secret.not_found');
  return rows[0];
}

// On the transaction's own connection: asking the pool for a second one here could exhaust it.
async function blockedInTx(client: pg.PoolClient, row: SecretRow): Promise<boolean> {
  const { rowCount } = await client.query(
    'SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
    [row.user_a_id, row.user_b_id],
  );
  return Boolean(rowCount);
}

export async function acceptSecretChat(me: UserRow, sessionId: number | null, chatId: number, publicKey: string): Promise<SecretChatInfo> {
  const session = requireSession(sessionId);
  checkKey(publicKey);
  await tx(async (client) => {
    const row = await lockSecret(client, chatId, me.id);
    if (row.requested_by === me.id) throw conflict('secret.accept_own');
    const status = statusOf(row);
    if (status === 'closed' || (await blockedInTx(client, row))) throw conflict('secret.closed');
    if (status === 'accepted') throw conflict('secret.already_accepted');
    // Echoing the requester's own key back would make both directions share one key pair.
    if (publicKey === row.requester_key) throw badRequest('secret.key_invalid');
    await client.query('UPDATE secret_chats SET accepter_key = $2, accepter_session = $3 WHERE chat_id = $1', [chatId, publicKey, session]);
    await client.query("UPDATE chats SET status = 'accepted', accepted_at = NOW() WHERE id = $1", [chatId]);
  });
  await emitUpdated(chatId);
  return infoFor(chatId, me.id, session);
}

async function closeByIds(chatIds: number[]): Promise<void> {
  if (chatIds.length === 0) return;
  const closed = await tx(async (client) => {
    const { rows } = await client.query<{ chat_id: number }>(
      'UPDATE secret_chats SET closed_at = NOW() WHERE chat_id = ANY($1::int[]) AND closed_at IS NULL RETURNING chat_id',
      [chatIds],
    );
    await client.query('DELETE FROM secret_envelopes WHERE chat_id = ANY($1::int[])', [chatIds]);
    return rows.map((r) => r.chat_id);
  });
  for (const id of closed) await emitUpdated(id);
}

/** Any device of either person may close: it only destroys, never reads. */
export async function closeSecretChat(meId: number, chatId: number): Promise<void> {
  await loadFor(chatId, meId);
  await closeByIds([chatId]);
}

/** Call it when somebody blocks somebody. */
export async function closeSecretChatsBetween(a: number, b: number): Promise<void> {
  const rows = await query<{ chat_id: number }>(
    `SELECT s.chat_id FROM secret_chats s JOIN chats c ON c.id = s.chat_id
      WHERE s.closed_at IS NULL AND c.user_a_id = LEAST($1::int, $2::int) AND c.user_b_id = GREATEST($1::int, $2::int)`,
    [a, b],
  );
  await closeByIds(rows.map((r) => r.chat_id));
}

/** The chat must be live and the caller must be on the device that holds the keys. */
function requireBound(row: SecretRow, userId: number, sessionId: number | null): void {
  if (statusOf(row) === 'closed') throw conflict('secret.closed');
  if (statusOf(row) !== 'accepted') throw conflict('secret.not_accepted');
  if (sessionId === null || sessionOf(row, userId) !== sessionId) throw forbidden('secret.other_device');
}

export async function listEnvelopes(meId: number, sessionId: number | null, chatId: number, after: number): Promise<{ envelopes: SecretEnvelope[]; hasMore: boolean }> {
  requireBound(await loadFor(chatId, meId), meId, sessionId);
  const limit = 200;
  const rows = await query<EnvelopeRow>(
    `SELECT * FROM secret_envelopes
      WHERE chat_id = $1 AND sender_id <> $2 AND id > $3 AND ciphertext <> ''
        AND created_at > NOW() - make_interval(days => $4) ORDER BY id LIMIT $5`,
    [chatId, meId, after, ENVELOPE_TTL_DAYS, limit + 1],
  );
  return { envelopes: rows.slice(0, limit).map(toEnvelope), hasMore: rows.length > limit };
}

export async function sendEnvelope(
  meId: number,
  sessionId: number | null,
  chatId: number,
  body: { counter: number; nonce: string; ciphertext: string },
): Promise<SecretEnvelope> {
  if (body.nonce.length > 40 || decodedLength(body.nonce) !== NONCE_BYTES) throw badRequest('secret.envelope_invalid');
  const size = decodedLength(body.ciphertext);
  if (size === null || size <= TAG_BYTES) throw badRequest('secret.envelope_invalid');
  if (size > CIPHERTEXT_MAX_BYTES) throw badRequest('secret.too_long');

  const { row, envelope, fresh } = await tx(async (client) => {
    const locked = await lockSecret(client, chatId, meId);
    requireBound(locked, meId, sessionId);
    if (await blockedInTx(client, locked)) throw conflict('secret.closed');
    const { rows: [seen] } = await client.query<{ top: number | null; waiting: number }>(
      `SELECT MAX(counter) AS top, COUNT(*) FILTER (WHERE ciphertext <> '')::int AS waiting
         FROM secret_envelopes WHERE chat_id = $1 AND sender_id = $2`,
      [chatId, meId],
    );
    const { rows: [same] } = await client.query<EnvelopeRow>(
      'SELECT * FROM secret_envelopes WHERE chat_id = $1 AND sender_id = $2 AND counter = $3',
      [chatId, meId, body.counter],
    );
    if (same) {
      // A retry after a lost response gets the original answer; anything else is a reused counter.
      if (same.nonce === body.nonce && same.ciphertext === body.ciphertext) return { row: locked, envelope: toEnvelope(same), fresh: false };
      throw conflict('secret.counter_used');
    }
    if (seen.top !== null && body.counter < seen.top - COUNTER_WINDOW) throw conflict('secret.counter_used');
    if (body.counter > (seen.top ?? -1) + MAX_AHEAD) throw badRequest('secret.envelope_invalid');
    if (seen.waiting >= MAX_WAITING) throw tooMany('secret.mailbox_full');
    const { rows: [inserted] } = await client.query<EnvelopeRow>(
      'INSERT INTO secret_envelopes (chat_id, sender_id, counter, nonce, ciphertext) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [chatId, meId, body.counter, body.nonce, body.ciphertext],
    );
    return { row: locked, envelope: toEnvelope(inserted), fresh: true };
  });
  if (fresh) {
    const to = otherOf(row, meId);
    const bound = sessionOf(row, to);
    if (bound !== null) sendToSession(to, bound, { type: 'secret:envelope', envelope });
    await pushGeneric(to, chatId, 'letter');
  }
  return envelope;
}

/**
 * Destroys delivered letters. An empty row with only the counter is kept for the last 200, so a late
 * retry of a delivered letter is recognised instead of being delivered twice.
 */
export async function ackEnvelopes(meId: number, sessionId: number | null, chatId: number, upToId: number): Promise<void> {
  requireBound(await loadFor(chatId, meId), meId, sessionId);
  await exec(
    "UPDATE secret_envelopes SET nonce = '', ciphertext = '' WHERE chat_id = $1 AND sender_id <> $2 AND id <= $3 AND ciphertext <> ''",
    [chatId, meId, upToId],
  );
  await pruneTombstones(chatId);
}

async function pruneTombstones(chatId: number | null): Promise<void> {
  await exec(
    `DELETE FROM secret_envelopes e
      USING (SELECT chat_id, sender_id, MAX(counter) AS top FROM secret_envelopes
              WHERE $1::int IS NULL OR chat_id = $1 GROUP BY 1, 2) t
      WHERE e.chat_id = t.chat_id AND e.sender_id = t.sender_id AND e.ciphertext = '' AND e.counter < t.top - $2::int`,
    [chatId, COUNTER_WINDOW],
  );
}

/** Closes chats that lost a device or got blocked, and applies the 30-day limit. */
export async function runSecretMaintenance(): Promise<void> {
  const dead = await query<{ chat_id: number }>(
    `SELECT s.chat_id FROM secret_chats s JOIN chats c ON c.id = s.chat_id
      WHERE s.closed_at IS NULL AND (
        s.requester_session IS NULL
        OR (s.accepter_key IS NOT NULL AND s.accepter_session IS NULL)
        OR (s.accepter_key IS NULL AND c.created_at < NOW() - make_interval(days => $1))
        OR EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = c.user_a_id AND b.blocked_id = c.user_b_id)
                                             OR (b.blocker_id = c.user_b_id AND b.blocked_id = c.user_a_id)))`,
    [ENVELOPE_TTL_DAYS],
  );
  await closeByIds(dead.map((r) => r.chat_id));
  await exec(
    `UPDATE secret_envelopes SET nonce = '', ciphertext = ''
      WHERE ciphertext <> '' AND created_at < NOW() - make_interval(days => $1)`,
    [ENVELOPE_TTL_DAYS],
  );
  await pruneTombstones(null);
  // A closed chat holds no letters: after a month even the record of it goes.
  await exec(
    `DELETE FROM chats c USING secret_chats s
      WHERE s.chat_id = c.id AND c.kind = 'secret' AND s.closed_at < NOW() - make_interval(days => $1)`,
    [ENVELOPE_TTL_DAYS],
  );
}
