import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  AVATAR_COLORS,
  DISAPPEARING_OPTIONS,
  LOCALES,
  MESSAGE_EDIT_WINDOW_S,
  MESSAGE_MAX_CHARS,
  MESSAGE_MAX_PER_10S,
  MESSAGE_MAX_PER_DAY,
  MESSAGE_MAX_PER_HOUR,
  MESSAGE_STICKERS,
  NEW_ACCOUNT_AGE_S,
  NEW_ACCOUNT_MESSAGES_PER_HOUR,
  NEW_ACCOUNT_NEW_CONTACTS_PER_DAY,
  NEW_CONTACT_MAX_PER_DAY,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_CHARS,
  REACTION_EMOJIS,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  USERNAME_PATTERN,
  isValidAvatar,
  normalizeAvatarId,
  type Locale,
  type Message,
  type SearchResult,
} from '@pigeon/shared';
import { config } from './config';
import { exec, one, query } from './db';
import {
  bearerToken,
  findUserById,
  findUserByUsername,
  hashPassword,
  issueRefreshToken,
  passwordNeedsRehash,
  publicUser,
  resolveAccessToken,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  userToMe,
  verifyPassword,
  type AppEnv,
  type UserRow,
} from './auth';
import {
  ApiError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  tooMany,
  unauthorized,
} from './errors';
import {
  clearLoginFailures,
  loginBlocked,
  recordHit,
  recordLoginFailure,
  withinLimit,
} from './ratelimit';
import {
  blockFlags,
  buildChatState,
  buildHome,
  countVisibleMessages,
  fetchLastMessages,
  fetchMessageById,
  fetchMessagesAfter,
  fetchMessagesBefore,
  fetchPinnedMessage,
  getChatForUser,
  getChatRow,
  isBlockedBetween,
  partnerIdOf,
  searchCandidate,
  searchMessages,
  sendDeniedReason,
  type ChatRow,
} from './chat-service';
import {
  emitChatUpdated,
  emitDisappearing,
  emitMessageNew,
  emitMessageUpdated,
  emitPinned,
} from './events';
import { notifyNewMessage } from './notifications';
import {
  acceptPigeon,
  cancelPigeon,
  feedPigeon,
  requestPigeon,
  stylePigeon,
} from './pigeon-service';
import { disconnectUser, sendToUser } from './realtime';
import { buildAdminStats } from './admin-stats';

export const api = new Hono<AppEnv>();

// --- CORS ---------------------------------------------------------------------

function originAllowed(origin: string): boolean {
  if (config.corsOrigins.includes(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol === 'exp:' || url.protocol === 'exps:') return true;
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return true;
    if (url.hostname.endsWith('.exp.direct') || url.hostname.endsWith('.expo.dev')) return true;
  } catch {
    return false;
  }
  return false;
}

api.use(
  '*',
  cors({
    origin: (origin) => (origin && originAllowed(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  }),
);

// --- Middleware ---------------------------------------------------------------

const PUBLIC_PATHS = new Set([
  '/api/health',
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

api.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS' || PUBLIC_PATHS.has(c.req.path)) {
    await next();
    return;
  }
  const token = bearerToken(c.req.header('authorization'));
  if (!token) throw unauthorized('auth.required');
  c.set('user', await resolveAccessToken(token));
  c.set('ip', clientIp(c.req.header('x-forwarded-for')));
  await next();
});

api.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status as ContentfulStatusCode);
  }
  console.error('[api] unhandled error:', err);
  return c.json({ error: { code: 'common.server', message: 'Internal server error' } }, 500);
});

api.notFound((c) => c.json({ error: { code: 'common.not_found', message: 'Not found' } }, 404));

// --- Helpers ------------------------------------------------------------------

function parseBody<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest('validation.invalid', issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid body');
  }
  return result.data;
}

async function jsonBody(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function intParam(value: string | undefined, code: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw notFound(code);
  return n;
}

function validateUsername(username: string): void {
  if (!USERNAME_PATTERN.test(username)) throw badRequest('auth.username_invalid');
}

function validatePassword(password: string): void {
  if ([...password].length < PASSWORD_MIN_CHARS || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    throw badRequest('auth.password_invalid');
  }
}

function validateContent(content: string, code = 'chat.message_invalid'): string {
  const trimmed = content.trim();
  if (trimmed.length === 0) throw badRequest(code, 'Message is empty');
  if (trimmed.length > MESSAGE_MAX_CHARS) throw badRequest('chat.message_too_long');
  return trimmed;
}

const userAgentOf = (c: { req: { header: (name: string) => string | undefined } }) =>
  (c.req.header('user-agent') ?? '').slice(0, 255);

/** Real client IP behind Caddy: the proxy appends the peer as the last X-Forwarded-For entry. */
function clientIp(header: string | undefined): string {
  const parts = (header ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : 'local';
}

async function assertNotBlocked(chat: ChatRow): Promise<void> {
  if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw conflict('chat.blocked');
}

async function assertAccepted(chat: ChatRow): Promise<void> {
  if (chat.status !== 'accepted') throw conflict('chat.not_accepted');
}

/** Anti-spam limits: 20 messages / 10s, 120 (60 for new accounts) / hour, 300 / day. */
function assertWithinMessageLimits(user: UserRow): Array<[string, number, number]> {
  const isNewAccount = Date.now() - new Date(user.created_at).getTime() < NEW_ACCOUNT_AGE_S * 1000;
  const hourLimit = isNewAccount ? NEW_ACCOUNT_MESSAGES_PER_HOUR : MESSAGE_MAX_PER_HOUR;
  const checks: Array<[string, number, number]> = [
    [`msg10s:${user.id}`, MESSAGE_MAX_PER_10S, 10_000],
    [`msghour:${user.id}`, hourLimit, 3600_000],
    [`msgday:${user.id}`, MESSAGE_MAX_PER_DAY, 86400_000],
  ];
  for (const [key, limit, windowMs] of checks) {
    if (!withinLimit(key, limit, windowMs)) throw tooMany('chat.rate_limited');
  }
  return checks;
}

async function authPayload(user: UserRow, userAgent: string) {
  return {
    user: userToMe(user),
    accessToken: signAccessToken(user.id, user.session_epoch),
    refreshToken: await issueRefreshToken(user.id, userAgent),
  };
}

async function visibleMessageForUser(messageId: number, userId: number, chat: ChatRow): Promise<Message> {
  const message = await fetchMessageById(messageId, userId);
  if (!message) throw notFound('chat.message_not_found');
  return message;
}

type MessageRowLite = {
  id: number;
  chat_id: number;
  user_id: number | null;
  sticker: string | null;
  deleted_at: Date | null;
  expired_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
  content: string;
};

async function loadMessageWithChat(messageId: number, userId: number): Promise<{ message: MessageRowLite; chat: ChatRow }> {
  const row = await one<MessageRowLite>(
    'SELECT id, chat_id, user_id, sticker, deleted_at, expired_at, expires_at, created_at, content FROM messages WHERE id = $1',
    [messageId],
  );
  if (!row) throw notFound('chat.message_not_found');
  const chat = await getChatRow(row.chat_id);
  if (!chat || (chat.user_a_id !== userId && chat.user_b_id !== userId)) throw notFound('chat.message_not_found');
  return { message: row, chat };
}

function isRemoved(message: MessageRowLite): boolean {
  return message.deleted_at !== null || message.expired_at !== null
    || (message.expires_at !== null && new Date(message.expires_at).getTime() <= Date.now());
}

// --- Health -------------------------------------------------------------------

api.get('/api/health', (c) => c.json({ ok: true }));

// --- Auth ---------------------------------------------------------------------

const credentialsSchema = z.object({ username: z.string().trim(), password: z.string() });

api.post('/api/auth/register', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  if (!withinLimit(`register:${ip}`, 10, 3600_000)) throw tooMany('auth.register_rate_limited');
  // Count every attempt (even failed/duplicate ones) before the expensive hash, to stop CPU abuse.
  recordHit(`register:${ip}`);
  const body = parseBody(credentialsSchema, await jsonBody(c));
  validateUsername(body.username);
  validatePassword(body.password);

  const passwordHash = await hashPassword(body.password);
  let user: UserRow;
  try {
    const row = await one<UserRow>(
      `INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING *`,
      [body.username, passwordHash],
    );
    user = row as UserRow;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('auth.username_taken');
    throw err;
  }
  c.set('ip', ip);
  return c.json(await authPayload(user, userAgentOf(c)), 201);
});

api.post('/api/auth/login', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  const body = parseBody(credentialsSchema, await jsonBody(c));
  const username = body.username;
  if (username === '' || body.password === '') throw badRequest('auth.missing_credentials');
  if (loginBlocked(ip, username)) throw tooMany('auth.too_many_attempts');

  const user = await findUserByUsername(username);
  const ok = user ? await verifyPassword(body.password, user.password_hash) : false;
  if (!user || !ok) {
    recordLoginFailure(ip, username);
    throw unauthorized('auth.invalid_credentials');
  }
  if (passwordNeedsRehash(user.password_hash)) {
    // Migrazione trasparente: hash scrypt o Argon2 con parametri vecchi.
    const upgraded = await hashPassword(body.password);
    await exec('UPDATE users SET password_hash = $1 WHERE id = $2', [upgraded, user.id]);
  }
  clearLoginFailures(username);
  return c.json(await authPayload(user, userAgentOf(c)));
});

api.post('/api/auth/refresh', async (c) => {
  const body = parseBody(z.object({ refreshToken: z.string().min(10) }), await jsonBody(c));
  const rotated = await rotateRefreshToken(body.refreshToken, userAgentOf(c));
  if (!rotated) throw unauthorized('auth.session_expired');
  const user = await findUserById(rotated.userId);
  if (!user) throw unauthorized('auth.session_expired');
  return c.json({
    user: userToMe(user),
    accessToken: signAccessToken(user.id, user.session_epoch),
    refreshToken: rotated.refreshToken,
  });
});

api.post('/api/auth/logout', async (c) => {
  const body = parseBody(z.object({ refreshToken: z.string().min(10) }), await jsonBody(c));
  await revokeRefreshToken(body.refreshToken);
  return c.json({ ok: true });
});

// --- Me -----------------------------------------------------------------------

api.get('/api/me', (c) => c.json({ user: userToMe(c.get('user')) }));

const patchMeSchema = z.object({
  username: z.string().trim().optional(),
  avatarEmoji: z.string().optional(),
  avatarColor: z.string().optional(),
  notifyMessages: z.boolean().optional(),
  notifyPigeon: z.boolean().optional(),
  readReceipts: z.boolean().optional(),
  locale: z.string().optional(),
});

api.patch('/api/me', async (c) => {
  const user = c.get('user');
  const body = parseBody(patchMeSchema, await jsonBody(c));

  if (body.username !== undefined && body.username !== user.username) {
    validateUsername(body.username);
    try {
      await exec('UPDATE users SET username = $1 WHERE id = $2', [body.username, user.id]);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw conflict('auth.username_taken');
      throw err;
    }
  }
  if (body.avatarEmoji !== undefined) {
    if (!isValidAvatar(body.avatarEmoji)) throw badRequest('auth.avatar_invalid');
    await exec('UPDATE users SET avatar_emoji = $1 WHERE id = $2', [normalizeAvatarId(body.avatarEmoji), user.id]);
  }
  if (body.avatarColor !== undefined) {
    if (!(AVATAR_COLORS as readonly string[]).includes(body.avatarColor)) throw badRequest('auth.avatar_invalid');
    await exec('UPDATE users SET avatar_color = $1 WHERE id = $2', [body.avatarColor, user.id]);
  }
  if (body.notifyMessages !== undefined) {
    await exec('UPDATE users SET notify_messages = $1 WHERE id = $2', [body.notifyMessages, user.id]);
  }
  if (body.notifyPigeon !== undefined) {
    await exec('UPDATE users SET notify_pigeon = $1 WHERE id = $2', [body.notifyPigeon, user.id]);
  }
  if (body.readReceipts !== undefined) {
    await exec('UPDATE users SET read_receipts = $1 WHERE id = $2', [body.readReceipts, user.id]);
  }
  if (body.locale !== undefined) {
    if (!(LOCALES as readonly string[]).includes(body.locale)) throw badRequest('validation.invalid');
    await exec('UPDATE users SET locale = $1 WHERE id = $2', [body.locale, user.id]);
  }
  const fresh = await findUserById(user.id);
  return c.json({ user: userToMe(fresh as UserRow) });
});

api.post('/api/me/password', async (c) => {
  const user = c.get('user');
  const body = parseBody(
    z.object({ currentPassword: z.string(), newPassword: z.string() }),
    await jsonBody(c),
  );
  if (!withinLimit(`pwchange:${user.id}`, 5, 900_000)) throw tooMany('auth.too_many_attempts');
  if (!(await verifyPassword(body.currentPassword, user.password_hash))) {
    recordHit(`pwchange:${user.id}`);
    throw badRequest('auth.current_password_wrong');
  }
  validatePassword(body.newPassword);
  const passwordHash = await hashPassword(body.newPassword);
  const updated = await one<UserRow>(
    'UPDATE users SET password_hash = $1, session_epoch = session_epoch + 1 WHERE id = $2 RETURNING *',
    [passwordHash, user.id],
  );
  await revokeAllRefreshTokens(user.id);
  disconnectUser(user.id);
  return c.json({
    user: userToMe(updated as UserRow),
    accessToken: signAccessToken(user.id, (updated as UserRow).session_epoch),
    refreshToken: await issueRefreshToken(user.id, userAgentOf(c)),
  });
});

api.delete('/api/me', async (c) => {
  const user = c.get('user');
  const body = parseBody(z.object({ password: z.string() }), await jsonBody(c));
  if (!withinLimit(`deleteacct:${user.id}`, 5, 900_000)) throw tooMany('auth.too_many_attempts');
  if (!(await verifyPassword(body.password, user.password_hash))) {
    recordHit(`deleteacct:${user.id}`);
    throw badRequest('auth.password_wrong');
  }
  await exec('DELETE FROM users WHERE id = $1', [user.id]);
  disconnectUser(user.id);
  return c.json({ ok: true });
});

api.get('/api/me/bookmarks', async (c) => {
  const user = c.get('user');
  const rows = await query<{ message_id: number; chat_id: number }>(
    `SELECT mb.message_id, m.chat_id
       FROM message_bookmarks mb
       JOIN messages m ON m.id = mb.message_id
      WHERE mb.user_id = $1
        AND m.deleted_at IS NULL AND m.expired_at IS NULL
        AND (m.expires_at IS NULL OR m.expires_at > NOW())
      ORDER BY mb.created_at DESC
      LIMIT 100`,
    [user.id],
  );
  const items = [];
  for (const row of rows) {
    const message = await fetchMessageById(row.message_id, user.id);
    if (!message) continue;
    const chat = await getChatRow(row.chat_id);
    if (!chat) continue;
    const partnerId = partnerIdOf(chat, user.id);
    const partner = await findUserById(partnerId);
    if (!partner) continue;
    items.push({ chatId: row.chat_id, partner: publicUser(partner), message });
  }
  return c.json({ items });
});

// --- Push tokens ----------------------------------------------------------------

api.post('/api/push/token', async (c) => {
  const user = c.get('user');
  const body = parseBody(
    z.object({ token: z.string().trim().min(8).max(255), platform: z.string().max(16).optional() }),
    await jsonBody(c),
  );
  await exec(
    `INSERT INTO push_tokens (user_id, token, platform) VALUES ($1, $2, $3)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = NOW()`,
    [user.id, body.token, body.platform ?? 'unknown'],
  );
  return c.json({ ok: true });
});

api.delete('/api/push/token', async (c) => {
  const user = c.get('user');
  const body = parseBody(z.object({ token: z.string() }), await jsonBody(c));
  await exec('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [body.token, user.id]);
  return c.json({ ok: true });
});

// --- Directory / home -----------------------------------------------------------

api.get('/api/users/:username', async (c) => {
  const user = c.get('user');
  const username = c.req.param('username').trim();
  const result: SearchResult | null = USERNAME_PATTERN.test(username)
    ? await searchCandidate(user.id, username)
    : null;
  return c.json({ result });
});

api.get('/api/home', async (c) => {
  const user = c.get('user');
  return c.json(await buildHome(user.id));
});

// --- Admin (aggregated, anonymised statistics; is_admin only) -----------------------

api.get('/api/admin/stats', async (c) => {
  const user = c.get('user');
  if (!user.is_admin) throw forbidden('admin.required');
  return c.json(await buildAdminStats());
});

// --- Chat requests ------------------------------------------------------------------

const requestSchema = z.object({ username: z.string().trim(), content: z.string() });

api.post('/api/chats/request', async (c) => {
  const user = c.get('user');
  const body = parseBody(requestSchema, await jsonBody(c));
  const content = validateContent(body.content);
  const other = await findUserByUsername(body.username);
  if (!other) throw notFound('auth.user_not_found');
  if (other.id === user.id) throw badRequest('chat.self');
  if (await isBlockedBetween(user.id, other.id)) throw forbidden('chat.blocked');

  const a = Math.min(user.id, other.id);
  const b = Math.max(user.id, other.id);
  const existing = await one<ChatRow>('SELECT * FROM chats WHERE user_a_id = $1 AND user_b_id = $2', [a, b]);
  if (existing?.status === 'accepted') throw conflict('chat.already_open');
  let created = false;
  let chat = existing;
  if (!chat) {
    const isNewAccount = Date.now() - new Date(user.created_at).getTime() < NEW_ACCOUNT_AGE_S * 1000;
    const limit = isNewAccount ? NEW_ACCOUNT_NEW_CONTACTS_PER_DAY : NEW_CONTACT_MAX_PER_DAY;
    // contact_requests rows survive cancelled requests, so the quota cannot be reset.
    const recent = await one<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contact_requests WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 day'`,
      [user.id],
    );
    if ((recent?.n ?? 0) >= limit) throw tooMany('chat.new_contact_limit');
    const inserted = await one<ChatRow>(
      `INSERT INTO chats (user_a_id, user_b_id, status, requested_by)
       VALUES ($1, $2, 'pending', $3)
       ON CONFLICT (user_a_id, user_b_id) DO NOTHING
       RETURNING *`,
      [a, b, user.id],
    );
    if (inserted) {
      chat = inserted;
      created = true;
      await exec('INSERT INTO contact_requests (user_id) VALUES ($1)', [user.id]);
    } else {
      chat = await one<ChatRow>('SELECT * FROM chats WHERE user_a_id = $1 AND user_b_id = $2', [a, b]);
    }
  }
  if (!chat) throw new Error('chat could not be created');
  if (chat.status === 'accepted') throw conflict('chat.already_open');

  const visibleCount = await countVisibleMessages(chat.id);
  const denied = sendDeniedReason(chat, user.id, visibleCount, false);
  if (denied) throw conflict(denied);
  const checks = assertWithinMessageLimits(user);

  const expiresSeconds = chat.disappearing_seconds;
  const inserted = await one<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, content, expires_at)
     VALUES ($1, $2, $3, CASE WHEN $4 > 0 THEN NOW() + make_interval(secs => $4) ELSE NULL END)
     RETURNING id`,
    [chat.id, user.id, content, expiresSeconds],
  );
  const messageId = (inserted as { id: number }).id;
  for (const [key] of checks) recordHit(key);
  if (created) emitChatUpdated(chat);
  await emitMessageNew(chat, messageId);
  const message = await visibleMessageForUser(messageId, user.id, chat);
  await notifyNewMessage(chat, message, { senderLabel: user.username, excludeUserIds: [user.id] });
  return c.json({ chatId: chat.id, message }, 201);
});

api.post('/api/chats/:id/accept', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  if (chat.status !== 'pending') throw conflict('chat_request.closed');
  if (chat.requested_by === user.id) throw badRequest('chat_request.accept_own');
  if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw badRequest('chat_request.accept_blocked');
  await exec(`UPDATE chats SET status = 'accepted', accepted_at = NOW() WHERE id = $1 AND status = 'pending'`, [chat.id]);
  emitChatUpdated(chat);
  return c.json({ ok: true });
});

api.post('/api/chats/:id/decline', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  if (chat.status !== 'pending') throw conflict('chat_request.closed');
  if (chat.requested_by === user.id) throw badRequest('chat_request.decline_own');
  await exec(`UPDATE chats SET status = 'declined' WHERE id = $1 AND status = 'pending'`, [chat.id]);
  emitChatUpdated(chat);
  return c.json({ ok: true });
});

api.post('/api/chats/:id/cancel', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  if (chat.status !== 'pending') throw conflict('chat_request.closed');
  if (chat.requested_by !== user.id) throw badRequest('chat_request.cancel_only_sender');
  await exec(`DELETE FROM chats WHERE id = $1 AND status = 'pending' AND requested_by = $2`, [chat.id, user.id]);
  emitChatUpdated(chat);
  return c.json({ ok: true });
});

// --- Chat state and messages ---------------------------------------------------------

api.get('/api/chats/:id', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  return c.json(await buildChatState(chat, partner, user.id));
});

api.get('/api/chats/:id/messages', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  const after = Number(c.req.query('after'));
  const before = Number(c.req.query('before'));
  if (Number.isInteger(after) && after > 0) {
    return c.json(await fetchMessagesAfter(chat.id, user.id, after));
  }
  if (Number.isInteger(before) && before > 0) {
    return c.json(await fetchMessagesBefore(chat.id, user.id, before, 50));
  }
  return c.json(await fetchLastMessages(chat.id, user.id, 50));
});

api.get('/api/chats/:id/search', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  const q = (c.req.query('q') ?? '').trim();
  if (q === '') return c.json({ results: [] });
  if (q.length > 100) throw badRequest('validation.invalid');
  return c.json({ results: await searchMessages(chat.id, user.id, q) });
});

const sendMessageSchema = z.object({
  content: z.string().optional(),
  sticker: z.string().optional().nullable(),
  replyToId: z.number().int().positive().optional().nullable(),
});

api.post('/api/chats/:id/messages', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  const body = parseBody(sendMessageSchema, await jsonBody(c));

  let content = '';
  let sticker: string | null = null;
  if (body.sticker) {
    if (!(MESSAGE_STICKERS as readonly string[]).includes(body.sticker)) throw badRequest('chat.sticker_invalid');
    sticker = body.sticker;
  } else {
    content = validateContent(body.content ?? '');
  }

  const blocked = await isBlockedBetween(user.id, partner.id);
  const visibleCount = await countVisibleMessages(chat.id);
  const denied = sendDeniedReason(chat, user.id, visibleCount, blocked);
  if (denied) {
    if (denied === 'chat.not_participant') throw forbidden(denied);
    throw conflict(denied);
  }

  const checks = assertWithinMessageLimits(user);

  let replyToId: number | null = null;
  if (body.replyToId) {
    const reply = await one<{ id: number }>(
      `SELECT id FROM messages
        WHERE id = $1 AND chat_id = $2 AND deleted_at IS NULL AND expired_at IS NULL
          AND (expires_at IS NULL OR expires_at > NOW())`,
      [body.replyToId, chat.id],
    );
    if (!reply) throw badRequest('chat.reply_not_found');
    replyToId = reply.id;
  }

  const inserted = await one<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, content, sticker, reply_to_id, expires_at)
     VALUES ($1, $2, $3, $4, $5,
       CASE WHEN $6 > 0 THEN NOW() + make_interval(secs => $6) ELSE NULL END)
     RETURNING id`,
    [chat.id, user.id, content, sticker, replyToId, chat.disappearing_seconds],
  );
  const messageId = (inserted as { id: number }).id;
  for (const [key] of checks) recordHit(key);

  await emitMessageNew(chat, messageId);
  const message = await visibleMessageForUser(messageId, user.id, chat);
  await notifyNewMessage(chat, message, { senderLabel: user.username, excludeUserIds: [user.id] });
  return c.json({ message }, 201);
});

api.patch('/api/messages/:id', async (c) => {
  const user = c.get('user');
  const messageId = intParam(c.req.param('id'), 'chat.message_not_found');
  const body = parseBody(z.object({ content: z.string() }), await jsonBody(c));
  const content = validateContent(body.content);
  const { message, chat } = await loadMessageWithChat(messageId, user.id);
  if (message.user_id !== user.id) throw forbidden('chat.not_own_message');
  await assertNotBlocked(chat);
  if (isRemoved(message)) throw conflict('chat.message_deleted');
  if (message.sticker) throw badRequest('chat.sticker_edit');
  if (Date.now() - new Date(message.created_at).getTime() > MESSAGE_EDIT_WINDOW_S * 1000) {
    throw badRequest('chat.edit_window');
  }
  await exec(
    'UPDATE messages SET content = $1, edited_at = NOW(), updated_at = NOW() WHERE id = $2',
    [content, messageId],
  );
  await emitMessageUpdated(chat, messageId);
  return c.json({ message: await visibleMessageForUser(messageId, user.id, chat) });
});

api.delete('/api/messages/:id', async (c) => {
  const user = c.get('user');
  const messageId = intParam(c.req.param('id'), 'chat.message_not_found');
  const { message, chat } = await loadMessageWithChat(messageId, user.id);
  if (message.user_id !== user.id) throw forbidden('chat.not_own_message');
  await assertNotBlocked(chat);
  if (isRemoved(message)) throw conflict('chat.message_deleted');
  await exec(
    `UPDATE messages SET content = '', deleted_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [messageId],
  );
  await exec('DELETE FROM chat_pins WHERE message_id = $1', [messageId]);
  await emitMessageUpdated(chat, messageId);
  await emitPinned(chat);
  return c.json({ message: await visibleMessageForUser(messageId, user.id, chat) });
});

api.post('/api/messages/:id/reactions', async (c) => {
  const user = c.get('user');
  const messageId = intParam(c.req.param('id'), 'chat.message_not_found');
  const body = parseBody(z.object({ emoji: z.string() }), await jsonBody(c));
  if (!(REACTION_EMOJIS as readonly string[]).includes(body.emoji)) throw badRequest('chat.reaction_invalid');
  const { message, chat } = await loadMessageWithChat(messageId, user.id);
  await assertNotBlocked(chat);
  if (isRemoved(message)) throw conflict('chat.message_deleted');

  const existing = await one<{ emoji: string }>(
    'SELECT emoji FROM message_reactions WHERE message_id = $1 AND user_id = $2',
    [messageId, user.id],
  );
  if (!existing) {
    await exec(
      'INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)',
      [messageId, user.id, body.emoji],
    );
  } else if (existing.emoji === body.emoji) {
    await exec('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2', [messageId, user.id]);
  } else {
    await exec(
      'UPDATE message_reactions SET emoji = $1, created_at = NOW() WHERE message_id = $2 AND user_id = $3',
      [body.emoji, messageId, user.id],
    );
  }
  await exec('UPDATE messages SET updated_at = NOW() WHERE id = $1', [messageId]);
  await emitMessageUpdated(chat, messageId);
  return c.json({ message: await visibleMessageForUser(messageId, user.id, chat) });
});

api.post('/api/messages/:id/bookmark', async (c) => {
  const user = c.get('user');
  const messageId = intParam(c.req.param('id'), 'chat.message_not_found');
  const { message } = await loadMessageWithChat(messageId, user.id);
  if (isRemoved(message)) throw conflict('chat.message_deleted');
  const existing = await one<{ message_id: number }>(
    'SELECT message_id FROM message_bookmarks WHERE user_id = $1 AND message_id = $2',
    [user.id, messageId],
  );
  if (existing) {
    await exec('DELETE FROM message_bookmarks WHERE user_id = $1 AND message_id = $2', [user.id, messageId]);
  } else {
    await exec('INSERT INTO message_bookmarks (user_id, message_id) VALUES ($1, $2)', [user.id, messageId]);
  }
  return c.json({ bookmarked: !existing, message: await fetchMessageById(messageId, user.id) });
});

// --- Read receipts, typing, pin, disappearing, safety -----------------------------------

api.post('/api/chats/:id/read', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  const body = parseBody(z.object({ lastMessageId: z.number().int().nonnegative().optional() }), await jsonBody(c));
  const latest = await one<{ id: number | null }>(
    `SELECT MAX(id) AS id FROM messages
      WHERE chat_id = $1 AND deleted_at IS NULL AND expired_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW()) AND id <= $2`,
    [chat.id, body.lastMessageId ?? Number.MAX_SAFE_INTEGER],
  );
  const target = latest?.id ?? 0;
  if (target > 0) {
    await exec(
      `INSERT INTO chat_reads (chat_id, user_id, last_read_message_id, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (chat_id, user_id)
       DO UPDATE SET last_read_message_id = GREATEST(chat_reads.last_read_message_id, EXCLUDED.last_read_message_id),
                     updated_at = NOW()`,
      [chat.id, user.id, target],
    );
  }
  const row = await one<{ last_read_message_id: number }>(
    'SELECT last_read_message_id FROM chat_reads WHERE chat_id = $1 AND user_id = $2',
    [chat.id, user.id],
  );
  const lastReadMessageId = row?.last_read_message_id ?? 0;
  if (user.read_receipts && lastReadMessageId > 0) {
    sendToUser(partner.id, { type: 'chat:read', chatId: chat.id, userId: user.id, lastReadMessageId });
    sendToUser(user.id, { type: 'chat:read', chatId: chat.id, userId: user.id, lastReadMessageId });
  }
  return c.json({ lastReadMessageId });
});

api.post('/api/chats/:id/typing', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  const body = parseBody(z.object({ typing: z.boolean() }), await jsonBody(c));
  if (chat.status === 'accepted' && !(await isBlockedBetween(chat.user_a_id, chat.user_b_id))) {
    sendToUser(partner.id, { type: 'typing', chatId: chat.id, userId: user.id, typing: body.typing });
  }
  return c.json({ ok: true });
});

api.post('/api/chats/:id/pin', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  await assertAccepted(chat);
  await assertNotBlocked(chat);
  const body = parseBody(z.object({ messageId: z.number().int().positive() }), await jsonBody(c));
  const message = await one<{ id: number }>(
    `SELECT id FROM messages
      WHERE id = $1 AND chat_id = $2 AND deleted_at IS NULL AND expired_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())`,
    [body.messageId, chat.id],
  );
  if (!message) throw notFound('chat.message_not_found');
  await exec(
    `INSERT INTO chat_pins (chat_id, message_id, pinned_by) VALUES ($1, $2, $3)
     ON CONFLICT (chat_id) DO UPDATE SET message_id = EXCLUDED.message_id, pinned_by = EXCLUDED.pinned_by, created_at = NOW()`,
    [chat.id, message.id, user.id],
  );
  await emitPinned(chat);
  return c.json({ pinned: await fetchPinnedMessage(chat.id, user.id) });
});

api.delete('/api/chats/:id/pin', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  await assertAccepted(chat);
  await assertNotBlocked(chat);
  await exec('DELETE FROM chat_pins WHERE chat_id = $1', [chat.id]);
  await emitPinned(chat);
  return c.json({ pinned: null });
});

api.post('/api/chats/:id/disappearing', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat } = await getChatForUser(chatId, user.id);
  await assertAccepted(chat);
  await assertNotBlocked(chat);
  const body = parseBody(z.object({ seconds: z.number().int() }), await jsonBody(c));
  if (!(DISAPPEARING_OPTIONS as readonly number[]).includes(body.seconds)) {
    throw badRequest('chat.disappearing_invalid');
  }
  await exec('UPDATE chats SET disappearing_seconds = $1 WHERE id = $2', [body.seconds, chat.id]);
  emitDisappearing(chat, body.seconds);
  return c.json({ disappearingSeconds: body.seconds });
});

api.post('/api/chats/:id/block', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  await exec(
    'INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [user.id, partner.id],
  );
  emitChatUpdated(chat);
  return c.json({ ok: true });
});

api.delete('/api/chats/:id/block', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  await exec('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [user.id, partner.id]);
  emitChatUpdated(chat);
  return c.json({ ok: true });
});

api.post('/api/chats/:id/report', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  const body = parseBody(
    z.object({ reason: z.string(), details: z.string().max(REPORT_DETAILS_MAX).optional() }),
    await jsonBody(c),
  );
  if (!(REPORT_REASONS as readonly string[]).includes(body.reason)) throw badRequest('chat.report_reason_invalid');
  if (!withinLimit(`report:${user.id}`, 5, 3600_000)) throw tooMany('chat.report_rate_limited');
  recordHit(`report:${user.id}`);
  await exec(
    'INSERT INTO reports (reporter_id, reported_id, chat_id, reason, details) VALUES ($1, $2, $3, $4, $5)',
    [user.id, partner.id, chat.id, body.reason, (body.details ?? '').trim()],
  );
  return c.json({ ok: true });
});

// --- Pigeon ---------------------------------------------------------------------------

const pigeonSchema = z.object({
  action: z.enum(['request', 'accept', 'decline', 'cancel', 'feed', 'style']),
  style: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

api.post('/api/chats/:id/pigeon', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const body = parseBody(pigeonSchema, await jsonBody(c));
  switch (body.action) {
    case 'request':
      await requestPigeon(chatId, user.id);
      break;
    case 'accept':
      await acceptPigeon(chatId, user.id);
      break;
    case 'decline':
    case 'cancel':
      await cancelPigeon(chatId, user.id, body.action);
      break;
    case 'feed':
      await feedPigeon(chatId, user.id);
      break;
    case 'style': {
      const input = (body.style && typeof body.style === 'object')
        ? body.style
        : (body as Record<string, unknown>);
      await stylePigeon(chatId, user.id, input);
      break;
    }
  }
  return c.json({ ok: true });
});

