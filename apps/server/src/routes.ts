import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  AVATAR_COLORS,
  DISAPPEARING_OPTIONS,
  LEGAL_VERSION,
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
  isValidEmail,
  normalizeAvatarId,
  normalizeEmail,
  type Locale,
  type Message,
  type SearchResult,
  type SessionInfo,
} from '@pigeon/shared';
import { config } from './config';
import { exec, one, query, toIsoRequired } from './db';
import {
  bearerToken,
  findUserById,
  findUserByIdentifier,
  findUserByUsername,
  hashPassword,
  issueEmailRecoveryCode,
  issueRecoveryCodes,
  issueRefreshToken,
  passwordNeedsRehash,
  publicUser,
  recoverAccountWithCode,
  recoverAccountWithEmailCode,
  recoveryCodeStatus,
  resolveAccessToken,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  touchLastSeen,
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
  searchAllMessages,
  searchMessages,
  sendDeniedReason,
  type ChatRow,
} from './chat-service';
import {
  emitChatUpdated,
  emitDisappearing,
  emitMessageNew,
  emitMessageUpdated,
  emitPigeon,
  emitPinned,
} from './events';
import { notifyNewMessage } from './notifications';
import {
  acceptPigeon,
  cancelPigeon,
  feedPigeon,
  releasePendingPigeon,
  requestPigeon,
  stylePigeon,
} from './pigeon-service';
import { listDovecote } from './dovecote';
import { disconnectSession, disconnectUser, sendToUser } from './realtime';
import { buildAdminStats } from './admin-stats';
import { sendRecoveryCodeEmail } from './mail';
import { extractFirstUrl, fetchLinkPreview } from './link-preview';
import { newStorageKey, readMediaFile, saveMediaFile, verifyMediaToken } from './media';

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
  '/api/auth/recover',
  '/api/auth/recover/request',
  '/api/auth/recover/email',
]);

const SIGNED_MEDIA_PATH = /^\/api\/media\/\d+$/;

api.use('*', async (c, next) => {
  const signedMedia = c.req.method === 'GET' && SIGNED_MEDIA_PATH.test(c.req.path);
  if (c.req.method === 'OPTIONS' || PUBLIC_PATHS.has(c.req.path) || signedMedia) {
    await next();
    return;
  }
  const token = bearerToken(c.req.header('authorization'));
  if (!token) throw unauthorized('auth.required');
  const { user, sessionId } = await resolveAccessToken(token);
  c.set('user', user);
  c.set('sessionId', sessionId);
  c.set('ip', clientIp(c.req.header('x-forwarded-for')));
  // Updated Terms/Privacy must be accepted before using the service, while
  // account settings, security/data-rights endpoints stay reachable.
  const path = c.req.path;
  const termsExempt =
    path === '/api/me' ||
    path === '/api/me/terms' ||
    path === '/api/me/export' ||
    path === '/api/me/password' ||
    path === '/api/me/email' ||
    path === '/api/me/recovery-codes' ||
    path.startsWith('/api/me/sessions') ||
    path.startsWith('/api/push/');
  if (user.terms_version !== LEGAL_VERSION && !termsExempt) throw forbidden('auth.terms_required');
  if (user.show_last_seen) void touchLastSeen(user.id).catch(() => undefined);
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
  const refresh = await issueRefreshToken(user.id, userAgent);
  return {
    user: userToMe(user),
    accessToken: signAccessToken(user.id, user.session_epoch, refresh.sessionId),
    refreshToken: refresh.token,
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
  media_id: number | null;
  deleted_at: Date | null;
  expired_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
  content: string;
};

async function loadMessageWithChat(messageId: number, userId: number): Promise<{ message: MessageRowLite; chat: ChatRow }> {
  const row = await one<MessageRowLite>(
    'SELECT id, chat_id, user_id, sticker, media_id, deleted_at, expired_at, expires_at, created_at, content FROM messages WHERE id = $1',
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

/** Fetches the OpenGraph card of the first URL in a message, then broadcasts the update. */
function queueLinkPreview(chat: ChatRow, messageId: number, content: string): void {
  const url = extractFirstUrl(content);
  if (!url) return;
  void (async () => {
    try {
      const preview = await fetchLinkPreview(url);
      if (!preview) return;
      const updated = await one<{ id: number }>(
        `UPDATE messages SET link_preview = $1, updated_at = NOW()
          WHERE id = $2 AND deleted_at IS NULL AND expired_at IS NULL
          RETURNING id`,
        [JSON.stringify(preview), messageId],
      );
      if (updated) await emitMessageUpdated(chat, messageId);
    } catch (err) {
      console.warn('[link-preview] failed:', (err as Error).message);
    }
  })();
}

// --- Health -------------------------------------------------------------------

api.get('/api/health', (c) => c.json({ ok: true }));

// --- Auth ---------------------------------------------------------------------

const credentialsSchema = z.object({ username: z.string().trim(), password: z.string() });
const registerSchema = credentialsSchema.extend({
  email: z.string().optional(),
  acceptTerms: z.boolean().optional(),
});

api.post('/api/auth/register', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  if (!withinLimit(`register:${ip}`, 10, 3600_000)) throw tooMany('auth.register_rate_limited');
  // Count every attempt (even failed/duplicate ones) before the expensive hash, to stop CPU abuse.
  recordHit(`register:${ip}`);
  const body = parseBody(registerSchema, await jsonBody(c));
  validateUsername(body.username);
  validatePassword(body.password);
  // Terms + Privacy acceptance is required before we store any personal data.
  if (body.acceptTerms !== true) throw badRequest('auth.terms_required');
  let email: string | null = null;
  if (body.email && body.email.trim() !== '') {
    if (!isValidEmail(body.email)) throw badRequest('auth.email_invalid');
    email = normalizeEmail(body.email);
  }

  const passwordHash = await hashPassword(body.password);
  let user: UserRow;
  try {
    const row = await one<UserRow>(
      `INSERT INTO users (username, password_hash, email, terms_version, terms_accepted_at)
       VALUES ($1, $2, $3, $4, NOW()) RETURNING *`,
      [body.username, passwordHash, email, LEGAL_VERSION],
    );
    user = row as UserRow;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      const constraint = (err as { constraint?: string }).constraint;
      throw conflict(constraint === 'users_email_lower_idx' ? 'auth.email_taken' : 'auth.username_taken');
    }
    throw err;
  }
  c.set('ip', ip);
  const recoveryCodes = await issueRecoveryCodes(user.id);
  return c.json({ ...(await authPayload(user, userAgentOf(c))), recoveryCodes }, 201);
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
    accessToken: signAccessToken(user.id, user.session_epoch, rotated.sessionId),
    refreshToken: rotated.refreshToken,
  });
});

api.post('/api/auth/logout', async (c) => {
  const body = parseBody(z.object({ refreshToken: z.string().min(10) }), await jsonBody(c));
  const revoked = await revokeRefreshToken(body.refreshToken);
  if (revoked) disconnectSession(revoked.userId, revoked.sessionId);
  return c.json({ ok: true });
});

const recoverSchema = z.object({
  username: z.string().trim(),
  code: z.string(),
  newPassword: z.string(),
});

api.post('/api/auth/recover', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  const body = parseBody(recoverSchema, await jsonBody(c));
  const username = body.username;
  if (username === '' || body.code.trim() === '' || body.newPassword === '') {
    throw badRequest('auth.missing_credentials');
  }
  validatePassword(body.newPassword);
  const userKey = username.toLowerCase();
  if (!withinLimit(`recover-ip:${ip}`, 20, 900_000) || !withinLimit(`recover-user:${userKey}`, 8, 900_000)) {
    throw tooMany('auth.too_many_attempts');
  }
  recordHit(`recover-ip:${ip}`);
  recordHit(`recover-user:${userKey}`);
  // Always hash before touching the DB so unknown usernames take the same path.
  const passwordHash = await hashPassword(body.newPassword);
  const updated = await recoverAccountWithCode(username, body.code, passwordHash);
  if (!updated) throw unauthorized('auth.invalid_recovery_code');
  clearLoginFailures(username);
  disconnectUser(updated.id);
  return c.json(await authPayload(updated, userAgentOf(c)));
});

api.post('/api/auth/recover/request', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  const body = parseBody(z.object({ identifier: z.string().trim() }), await jsonBody(c));
  const identifier = body.identifier;
  if (identifier === '') throw badRequest('auth.missing_credentials');
  const userKey = identifier.toLowerCase();
  if (!withinLimit(`recover-mail-ip:${ip}`, 15, 900_000) || !withinLimit(`recover-mail-user:${userKey}`, 4, 900_000)) {
    throw tooMany('auth.too_many_attempts');
  }
  recordHit(`recover-mail-ip:${ip}`);
  recordHit(`recover-mail-user:${userKey}`);
  const user = await findUserByIdentifier(identifier);
  if (user?.email) {
    const email = user.email;
    // Issue + send off the response path so unknown identifiers and accounts
    // without email take the same time and cannot be distinguished.
    void (async () => {
      try {
        const code = await issueEmailRecoveryCode(user);
        if (code) await sendRecoveryCodeEmail(email, user.username, code);
      } catch (err) {
        console.error('[mail] recovery email failed:', (err as Error).message);
      }
    })();
  }
  // Always the same answer so the endpoint cannot be used to discover emails/usernames.
  return c.json({ ok: true });
});

api.post('/api/auth/recover/email', async (c) => {
  const ip = clientIp(c.req.header('x-forwarded-for'));
  const body = parseBody(
    z.object({ identifier: z.string().trim(), code: z.string(), newPassword: z.string() }),
    await jsonBody(c),
  );
  const identifier = body.identifier;
  if (identifier === '' || body.code.trim() === '' || body.newPassword === '') {
    throw badRequest('auth.missing_credentials');
  }
  validatePassword(body.newPassword);
  const userKey = identifier.toLowerCase();
  if (!withinLimit(`recover-email-ip:${ip}`, 20, 900_000) || !withinLimit(`recover-email-user:${userKey}`, 8, 900_000)) {
    throw tooMany('auth.too_many_attempts');
  }
  recordHit(`recover-email-ip:${ip}`);
  recordHit(`recover-email-user:${userKey}`);
  const passwordHash = await hashPassword(body.newPassword);
  const updated = await recoverAccountWithEmailCode(identifier, body.code, passwordHash);
  if (!updated) throw unauthorized('auth.invalid_email_code');
  clearLoginFailures(updated.username);
  disconnectUser(updated.id);
  return c.json(await authPayload(updated, userAgentOf(c)));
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
  showLastSeen: z.boolean().optional(),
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
  if (body.showLastSeen !== undefined) {
    // Turning visibility off also erases the stored timestamp (data minimisation).
    await exec(
      `UPDATE users
          SET show_last_seen = $1,
              last_seen_at = CASE WHEN $1 THEN NOW() ELSE NULL END
        WHERE id = $2`,
      [body.showLastSeen, user.id],
    );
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
  const refresh = await issueRefreshToken(user.id, userAgentOf(c));
  return c.json({
    user: userToMe(updated as UserRow),
    accessToken: signAccessToken(user.id, (updated as UserRow).session_epoch, refresh.sessionId),
    refreshToken: refresh.token,
  });
});

api.post('/api/me/email', async (c) => {
  const user = c.get('user');
  const body = parseBody(
    z.object({ email: z.string(), password: z.string() }),
    await jsonBody(c),
  );
  if (!withinLimit(`emailchange:${user.id}`, 5, 900_000)) throw tooMany('auth.too_many_attempts');
  recordHit(`emailchange:${user.id}`);
  if (!(await verifyPassword(body.password, user.password_hash))) {
    throw badRequest('auth.password_wrong');
  }
  let email: string | null = null;
  if (body.email.trim() !== '') {
    if (!isValidEmail(body.email)) throw badRequest('auth.email_invalid');
    email = normalizeEmail(body.email);
  }
  try {
    await exec('UPDATE users SET email = $1 WHERE id = $2', [email, user.id]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('auth.email_taken');
    throw err;
  }
  await exec("DELETE FROM email_codes WHERE user_id = $1 AND purpose = 'recover' AND used_at IS NULL", [user.id]);
  const fresh = await findUserById(user.id);
  return c.json({ user: userToMe(fresh as UserRow) });
});

api.post('/api/me/terms', async (c) => {
  const user = c.get('user');
  parseBody(z.object({ accept: z.literal(true) }), await jsonBody(c));
  const updated = await one<UserRow>(
    'UPDATE users SET terms_version = $1, terms_accepted_at = NOW() WHERE id = $2 RETURNING *',
    [LEGAL_VERSION, user.id],
  );
  return c.json({ user: userToMe(updated as UserRow) });
});

api.get('/api/me/sessions', async (c) => {
  const user = c.get('user');
  const sessionId = c.get('sessionId');
  const rows = await query<{ id: number; user_agent: string; created_at: Date; last_used_at: Date }>(
    `SELECT id, user_agent, created_at, last_used_at
       FROM refresh_tokens
      WHERE user_id = $1 AND expires_at > NOW()
      ORDER BY last_used_at DESC`,
    [user.id],
  );
  const sessions: SessionInfo[] = rows.map((row) => ({
    id: row.id,
    userAgent: row.user_agent,
    createdAt: toIsoRequired(row.created_at),
    lastUsedAt: toIsoRequired(row.last_used_at),
    current: row.id === sessionId,
  }));
  return c.json({ sessions });
});

api.delete('/api/me/sessions/:id', async (c) => {
  const user = c.get('user');
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw badRequest('validation.invalid');
  const result = await exec('DELETE FROM refresh_tokens WHERE id = $1 AND user_id = $2', [id, user.id]);
  const removed = (result.rowCount ?? 0) > 0;
  if (removed) disconnectSession(user.id, id);
  return c.json({ ok: true, current: removed && id === c.get('sessionId') });
});

api.post('/api/me/sessions/revoke-others', async (c) => {
  const user = c.get('user');
  const sessionId = c.get('sessionId');
  // Legacy tokens without a session id must refresh first: otherwise we would
  // delete every session including the caller's.
  if (sessionId === null) throw unauthorized('auth.session_expired');
  const removed = await query<{ id: number }>(
    'DELETE FROM refresh_tokens WHERE user_id = $1 AND id <> $2 RETURNING id',
    [user.id, sessionId],
  );
  for (const row of removed) disconnectSession(user.id, row.id);
  return c.json({ ok: true });
});

// GDPR art. 15/20: everything tied to the account, as downloadable JSON.
api.get('/api/me/export', async (c) => {
  const user = c.get('user');
  const messages = await query<{
    id: number; chat_id: number; content: string; sticker: string | null;
    created_at: Date; updated_at: Date; edited_at: Date | null;
    deleted_at: Date | null; expires_at: Date | null; voice_duration_ms: number | null;
  }>(
    `SELECT m.id, m.chat_id, m.content, m.sticker, m.created_at, m.updated_at, m.edited_at,
            m.deleted_at, m.expires_at, md.duration_ms AS voice_duration_ms
       FROM messages m
       LEFT JOIN media md ON md.id = m.media_id
      WHERE m.user_id = $1 ORDER BY m.id`,
    [user.id],
  );
  const bookmarks = await query<{ partner: string; content: string; sticker: string | null; created_at: Date }>(
    `SELECT partner.username AS partner, m.content, m.sticker, m.created_at
       FROM message_bookmarks mb
       JOIN messages m ON m.id = mb.message_id
       JOIN chats c ON c.id = m.chat_id
       JOIN users partner ON partner.id = CASE WHEN c.user_a_id = $1 THEN c.user_b_id ELSE c.user_a_id END
      WHERE mb.user_id = $1 ORDER BY mb.created_at`,
    [user.id],
  );
  const blocks = await query<{ username: string; created_at: Date }>(
    `SELECT u.username, b.created_at
       FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 ORDER BY b.created_at`,
    [user.id],
  );
  const reports = await query<{ reason: string; details: string; status: string; created_at: Date }>(
    'SELECT reason, details, status, created_at FROM reports WHERE reporter_id = $1 ORDER BY id',
    [user.id],
  );
  const pigeons = await query<{
    name: string | null; personality: string | null; color: string; eyes: string | null;
    food: string; accessories: string | null; hunger: number; stage: string; created_at: Date;
  }>(
    `SELECT name, personality, color, eyes, food, accessories, hunger, stage, created_at
       FROM pigeons WHERE requested_by = $1 ORDER BY id`,
    [user.id],
  );
  const sessions = await query<{ user_agent: string; created_at: Date; last_used_at: Date; expires_at: Date }>(
    `SELECT user_agent, created_at, last_used_at, expires_at
       FROM refresh_tokens WHERE user_id = $1 ORDER BY created_at`,
    [user.id],
  );

  c.header('content-disposition', `attachment; filename="pigeon-export-${user.username}.json"`);
  return c.json({
    format: 'pigeon-account-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      username: user.username,
      email: user.email,
      avatarEmoji: user.avatar_emoji,
      avatarColor: user.avatar_color,
      locale: user.locale,
      createdAt: toIsoRequired(user.created_at),
      termsVersion: user.terms_version,
      termsAcceptedAt: user.terms_accepted_at ? toIsoRequired(user.terms_accepted_at) : null,
      lastSeenAt: user.last_seen_at ? toIsoRequired(user.last_seen_at) : null,
      preferences: {
        notifyMessages: user.notify_messages,
        notifyPigeon: user.notify_pigeon,
        readReceipts: user.read_receipts,
        showLastSeen: user.show_last_seen,
      },
    },
    sessions: sessions.map((s) => ({
      userAgent: s.user_agent,
      createdAt: toIsoRequired(s.created_at),
      lastUsedAt: toIsoRequired(s.last_used_at),
      expiresAt: toIsoRequired(s.expires_at),
    })),
    messages: messages.map((m) => ({
      id: m.id,
      chatId: m.chat_id,
      content: m.content,
      sticker: m.sticker,
      createdAt: toIsoRequired(m.created_at),
      updatedAt: toIsoRequired(m.updated_at),
      editedAt: m.edited_at ? toIsoRequired(m.edited_at) : null,
      deletedAt: m.deleted_at ? toIsoRequired(m.deleted_at) : null,
      expiresAt: m.expires_at ? toIsoRequired(m.expires_at) : null,
      voiceDurationMs: m.voice_duration_ms,
    })),
    bookmarks: bookmarks.map((b) => ({
      partner: b.partner,
      content: b.content,
      sticker: b.sticker,
      createdAt: toIsoRequired(b.created_at),
    })),
    blockedUsers: blocks.map((b) => ({ username: b.username, createdAt: toIsoRequired(b.created_at) })),
    reports: reports.map((r) => ({
      reason: r.reason,
      details: r.details,
      status: r.status,
      createdAt: toIsoRequired(r.created_at),
    })),
    pigeons: pigeons.map((p) => ({
      name: p.name,
      personality: p.personality,
      stage: p.stage,
      style: { color: p.color, eyes: p.eyes, food: p.food, accessories: p.accessories },
      hunger: p.hunger,
      createdAt: toIsoRequired(p.created_at),
    })),
  });
});

api.get('/api/me/recovery-codes', async (c) => {
  const user = c.get('user');
  return c.json(await recoveryCodeStatus(user.id));
});

api.post('/api/me/recovery-codes', async (c) => {
  const user = c.get('user');
  const body = parseBody(z.object({ password: z.string() }), await jsonBody(c));
  if (!withinLimit(`recoverygen:${user.id}`, 5, 900_000)) throw tooMany('auth.too_many_attempts');
  recordHit(`recoverygen:${user.id}`);
  if (!(await verifyPassword(body.password, user.password_hash))) {
    throw badRequest('auth.password_wrong');
  }
  const codes = await issueRecoveryCodes(user.id);
  const status = await recoveryCodeStatus(user.id);
  return c.json({ ...status, codes });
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
  const sessionId = c.get('sessionId');
  const body = parseBody(
    z.object({ token: z.string().trim().min(8).max(255), platform: z.string().max(16).optional() }),
    await jsonBody(c),
  );
  await exec(
    `INSERT INTO push_tokens (user_id, token, platform, session_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (token) DO UPDATE
       SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform,
           session_id = EXCLUDED.session_id, updated_at = NOW()`,
    [user.id, body.token, body.platform ?? 'unknown', sessionId],
  );
  return c.json({ ok: true });
});

api.delete('/api/push/token', async (c) => {
  const user = c.get('user');
  const body = parseBody(z.object({ token: z.string() }), await jsonBody(c));
  await exec('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [body.token, user.id]);
  return c.json({ ok: true });
});

// --- Media (voice notes) ---------------------------------------------------------

const VOICE_MIME_TYPES = new Set([
  'audio/webm', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/3gpp',
]);
const VOICE_MAX_DURATION_MS = 5 * 60_000;

api.post('/api/media/voice', async (c) => {
  const user = c.get('user');
  if (!withinLimit(`voice:${user.id}`, 30, 3600_000)) throw tooMany('common.rate_limited');
  const form = await c.req.parseBody();
  const file = form['file'];
  if (!file || typeof file === 'string') throw badRequest('chat.voice_invalid');
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  if (!VOICE_MIME_TYPES.has(mime)) throw badRequest('chat.voice_invalid');
  if (file.size <= 0) throw badRequest('chat.voice_invalid');
  if (file.size > config.voiceMaxBytes) throw badRequest('chat.voice_too_large');
  const durationMs = Math.round(Number(form['durationMs']));
  if (!Number.isFinite(durationMs) || durationMs < 300 || durationMs > VOICE_MAX_DURATION_MS) {
    throw badRequest('chat.voice_invalid');
  }

  const data = Buffer.from(await file.arrayBuffer());
  const storageKey = newStorageKey();
  await saveMediaFile(storageKey, data);
  const row = await one<{ id: number }>(
    `INSERT INTO media (user_id, kind, mime, size_bytes, duration_ms, storage_key)
     VALUES ($1, 'voice', $2, $3, $4, $5) RETURNING id`,
    [user.id, mime, data.length, durationMs, storageKey],
  );
  recordHit(`voice:${user.id}`);
  return c.json({ media: { id: (row as { id: number }).id, durationMs, mime } }, 201);
});

api.get('/api/media/:id', async (c) => {
  const mediaId = intParam(c.req.param('id'), 'common.not_found');
  const viewer = verifyMediaToken(mediaId, {
    v: c.req.query('v'),
    exp: c.req.query('exp'),
    sig: c.req.query('sig'),
  });
  if (viewer === null) throw unauthorized('auth.required');
  const row = await one<{ storage_key: string; mime: string }>(
    'SELECT storage_key, mime FROM media WHERE id = $1',
    [mediaId],
  );
  if (!row) throw notFound('common.not_found');
  const data = await readMediaFile(row.storage_key);
  if (!data) throw notFound('common.not_found');
  c.header('content-type', row.mime);
  c.header('cache-control', 'private, max-age=3600');
  c.header('x-content-type-options', 'nosniff');
  return c.body(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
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

api.get('/api/search/messages', async (c) => {
  const user = c.get('user');
  const q = (c.req.query('q') ?? '').trim();
  if (q === '') return c.json({ results: [] });
  if (q.length > 100) throw badRequest('validation.invalid');
  return c.json({ results: await searchAllMessages(user.id, q) });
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
  voiceId: z.number().int().positive().optional(),
  replyToId: z.number().int().positive().optional().nullable(),
});

api.post('/api/chats/:id/messages', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const { chat, partner } = await getChatForUser(chatId, user.id);
  const body = parseBody(sendMessageSchema, await jsonBody(c));

  let content = '';
  let sticker: string | null = null;
  let mediaId: number | null = null;
  if (body.voiceId !== undefined) {
    if (body.sticker || (body.content ?? '').trim() !== '') throw badRequest('chat.message_invalid');
    // One-time use: a voice upload can be attached to exactly one message.
    const media = await one<{ id: number }>(
      `SELECT id FROM media
        WHERE id = $1 AND user_id = $2 AND kind = 'voice'
          AND NOT EXISTS (SELECT 1 FROM messages WHERE media_id = media.id)`,
      [body.voiceId, user.id],
    );
    if (!media) throw badRequest('chat.voice_invalid');
    mediaId = media.id;
  } else if (body.sticker) {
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
    `INSERT INTO messages (chat_id, user_id, content, sticker, media_id, reply_to_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6,
       CASE WHEN $7 > 0 THEN NOW() + make_interval(secs => $7) ELSE NULL END)
     RETURNING id`,
    [chat.id, user.id, content, sticker, mediaId, replyToId, chat.disappearing_seconds],
  );
  const messageId = (inserted as { id: number }).id;
  for (const [key] of checks) recordHit(key);

  await emitMessageNew(chat, messageId);
  queueLinkPreview(chat, messageId, content);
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
  if (message.media_id !== null) throw badRequest('chat.media_edit');
  if (Date.now() - new Date(message.created_at).getTime() > MESSAGE_EDIT_WINDOW_S * 1000) {
    throw badRequest('chat.edit_window');
  }
  await exec(
    'UPDATE messages SET content = $1, edited_at = NOW(), updated_at = NOW(), link_preview = NULL WHERE id = $2',
    [content, messageId],
  );
  queueLinkPreview(chat, messageId, content);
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

api.post('/api/messages/:id/forward', async (c) => {
  const user = c.get('user');
  const messageId = intParam(c.req.param('id'), 'chat.message_not_found');
  const body = parseBody(z.object({ toChatId: z.number().int().positive() }), await jsonBody(c));
  const { message, chat } = await loadMessageWithChat(messageId, user.id);
  if (isRemoved(message)) throw conflict('chat.message_deleted');
  await assertNotBlocked(chat);

  const target = await getChatForUser(body.toChatId, user.id);
  await assertAccepted(target.chat);
  await assertNotBlocked(target.chat);
  if (target.chat.id === chat.id) throw badRequest('chat.forward_same_chat');

  const checks = assertWithinMessageLimits(user);
  const inserted = await one<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, content, sticker, media_id, forwarded, expires_at)
     VALUES ($1, $2, $3, $4, $5, TRUE,
       CASE WHEN $6 > 0 THEN NOW() + make_interval(secs => $6) ELSE NULL END)
     RETURNING id`,
    [target.chat.id, user.id, message.content, message.sticker, message.media_id, target.chat.disappearing_seconds],
  );
  const forwardedId = (inserted as { id: number }).id;
  for (const [key] of checks) recordHit(key);
  await emitMessageNew(target.chat, forwardedId);
  queueLinkPreview(target.chat, forwardedId, message.content);
  const forwarded = await visibleMessageForUser(forwardedId, user.id, target.chat);
  await notifyNewMessage(target.chat, forwarded, { senderLabel: user.username, excludeUserIds: [user.id] });
  return c.json({ message: forwarded }, 201);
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
  if (await releasePendingPigeon(chat.id)) await emitPigeon(chat);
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
  poolId: z.number().int().positive().optional(),
}).passthrough();

// The shared dovecote is global: every logged-in user sees the same candidates.
api.get('/api/dovecote', async (c) => {
  return c.json({ pigeons: await listDovecote() });
});

api.post('/api/chats/:id/pigeon', async (c) => {
  const user = c.get('user');
  const chatId = intParam(c.req.param('id'), 'chat.not_found');
  const body = parseBody(pigeonSchema, await jsonBody(c));
  switch (body.action) {
    case 'request':
      await requestPigeon(chatId, user.id, body.poolId);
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

