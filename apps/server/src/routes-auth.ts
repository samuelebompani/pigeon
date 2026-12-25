// Accounts: registration, sessions, recovery, profile, data rights.
import { randomInt } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  BIO_MAX,
  DISPLAY_NAME_MAX,
  LEGACY_LEGAL_VERSION,
  LEGAL_VERSION,
  LOCALES,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_CHARS,
  USERNAME_PATTERN,
  isValidAvatar,
  isValidEmail,
  normalizeAvatarId,
  normalizeEmail,
  type SessionInfo,
} from '@pigeon/shared';
import { deleteAccount } from './account-service';
import {
  changePassword,
  endSessions,
  findUserById,
  findUserByIdentifier,
  findUserByUsername,
  hashPassword,
  issueEmailRecoveryCode,
  issueRecoveryCodes,
  issueRefreshToken,
  passwordNeedsRehash,
  recoverAccountWithCode,
  recoverAccountWithEmailCode,
  recoveryCodeStatus,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  userToMe,
  verifyPassword,
  wasRevoked,
  type AppEnv,
  type UserRow,
} from './auth';
import { listBookmarks } from './chat-service';
import { exec, one, pool, query, toIsoRequired } from './db';
import { badRequest, conflict, tooMany, unauthorized } from './errors';
import { emitPresence } from './events';
import { buildExport } from './export';
import { cleanLine, clientIp, jsonBody, MAX_ID, parseBody, respond } from './http';
import { sendRecoveryCodeEmail } from './mail';
import { assertOwnAvatar, releaseMedia } from './media-store';
import { accountKey, clearLoginFailures, loginBlocked, recordHit, recordLoginFailure, takeLogin, typedKey, withinLimit } from './ratelimit';
import { disconnectOtherSessions, disconnectSession, disconnectUser, isOnline } from './realtime';

let exporting: Promise<unknown> = Promise.resolve();

function validateUsername(username: string): void {
  if (!USERNAME_PATTERN.test(username)) throw badRequest('auth.username_invalid');
}

function validatePassword(password: string): void {
  if ([...password].length < PASSWORD_MIN_CHARS || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    throw badRequest('auth.password_invalid');
  }
}

function cleanDisplayName(value: string | null | undefined): string | null {
  const name = cleanLine(value ?? '');
  if (name.length > DISPLAY_NAME_MAX) throw badRequest('validation.invalid', 'displayName');
  return name || null;
}

const oneOf = <T>(list: readonly T[]): T => list[randomInt(list.length)] as T;

const userAgentOf = (c: { req: { header: (name: string) => string | undefined } }) =>
  (c.req.header('user-agent') ?? '').slice(0, 255);

async function authPayload(c: Context<AppEnv>, user: UserRow) {
  const refresh = await issueRefreshToken(user.id, userAgentOf(c), user.session_epoch);
  return {
    user: userToMe(user, c.get('v2')),
    accessToken: signAccessToken(user.id, user.session_epoch, refresh.sessionId),
    refreshToken: refresh.token,
  };
}

const credentialsSchema = z.object({ username: z.string().trim(), password: z.string() });
const registerSchema = credentialsSchema.extend({
  email: z.string().optional(),
  acceptTerms: z.boolean().optional(),
  locale: z.enum(['it', 'en']).optional(),
  displayName: z.string().max(200).nullable().optional(),
});

const recoverSchema = z.object({
  username: z.string().trim(),
  code: z.string(),
  newPassword: z.string(),
});

const patchMeSchema = z.object({
  username: z.string().trim().optional(),
  avatarEmoji: z.string().optional(),
  avatarColor: z.string().optional(),
  notifyMessages: z.boolean().optional(),
  notifyPigeon: z.boolean().optional(),
  readReceipts: z.boolean().optional(),
  showLastSeen: z.boolean().optional(),
  locale: z.string().optional(),
  displayName: z.string().max(200).nullable().optional(),
  bio: z.string().max(1000).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  avatarMediaId: z.number().int().positive().max(MAX_ID).nullable().optional(),
});

/** Which text this app has just shown: nobody accepts words they could not read. */
const shownTerms = (c: Context<AppEnv>): string => (c.get('v2') ? LEGAL_VERSION : LEGACY_LEGAL_VERSION);

export function registerAuthRoutes(api: Hono<AppEnv>): void {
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
    const displayName = cleanDisplayName(body.displayName);
    let email: string | null = null;
    if (body.email && body.email.trim() !== '') {
      if (!isValidEmail(body.email)) throw badRequest('auth.email_invalid');
      email = normalizeEmail(body.email);
    }

    const passwordHash = await hashPassword(body.password);
    let user: UserRow;
    try {
      const row = await one<UserRow>(
        `INSERT INTO users (username, password_hash, email, terms_version, locale, terms_accepted_at, display_name, avatar_emoji, avatar_color)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7, $8) RETURNING *`,
        // A badge drawn by lot, so that people who never choose one can still be told apart.
        [body.username, passwordHash, email, shownTerms(c), body.locale ?? 'it', displayName, oneOf(AVATAR_IDS), oneOf(AVATAR_COLORS)],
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
    return c.json({ ...(await authPayload(c, user)), recoveryCodes }, 201);
  });

  api.post('/api/auth/login', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    const body = parseBody(credentialsSchema, await jsonBody(c));
    const username = body.username;
    if (username === '' || body.password === '') throw badRequest('auth.missing_credentials');
    const user = await findUserByUsername(username);
    const account = accountKey(user, username);
    if (loginBlocked(ip, account) || (user && !takeLogin(ip, account))) throw tooMany('auth.too_many_attempts');

    // Counted before the slow check, or a burst of parallel guesses would all get through.
    recordLoginFailure(ip, account);
    const ok = user ? await verifyPassword(body.password, user.password_hash) : false;
    if (!user || !ok) throw unauthorized('auth.invalid_credentials');
    if (passwordNeedsRehash(user.password_hash)) {
      // Migrazione trasparente: hash scrypt o Argon2 con parametri vecchi.
      const upgraded = await hashPassword(body.password);
      // Unless the password has changed in the meantime.
      await exec('UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3', [upgraded, user.id, user.password_hash]);
    }
    clearLoginFailures(account, ip);
    return c.json(await authPayload(c, user));
  });

  api.post('/api/auth/refresh', async (c) => {
    const body = parseBody(z.object({ refreshToken: z.string().min(10) }), await jsonBody(c));
    const rotated = await rotateRefreshToken(body.refreshToken, userAgentOf(c));
    if (!rotated) {
      // Version 1 apps only know the first code.
      throw unauthorized(c.get('v2') && (await wasRevoked(body.refreshToken)) ? 'auth.session_revoked' : 'auth.session_expired');
    }
    const user = await findUserById(rotated.userId);
    if (!user) throw unauthorized('auth.session_expired');
    return c.json({
      user: userToMe(user, c.get('v2')),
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

  api.post('/api/auth/recover', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    const body = parseBody(recoverSchema, await jsonBody(c));
    const username = body.username;
    if (username === '' || body.code.trim() === '' || body.newPassword === '') {
      throw badRequest('auth.missing_credentials');
    }
    validatePassword(body.newPassword);
    const userKey = accountKey(await findUserByUsername(username), username);
    if (!withinLimit(`recover-ip:${ip}`, 20, 900_000) || !withinLimit(`recover-user:${userKey}`, 8, 900_000)) {
      throw tooMany('auth.too_many_attempts');
    }
    recordHit(`recover-ip:${ip}`);
    recordHit(`recover-user:${userKey}`);
    // Always hash before touching the DB so unknown usernames take the same path.
    const passwordHash = await hashPassword(body.newPassword);
    const updated = await recoverAccountWithCode(username, body.code, passwordHash);
    if (!updated) throw unauthorized('auth.invalid_recovery_code');
    clearLoginFailures(userKey);
    disconnectUser(updated.id);
    return c.json(await authPayload(c, updated));
  });

  api.post('/api/auth/recover/request', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    const body = parseBody(z.object({ identifier: z.string().trim() }), await jsonBody(c));
    const identifier = body.identifier;
    if (identifier === '') throw badRequest('auth.missing_credentials');
    const user = await findUserByIdentifier(identifier);
    const typed = `recover-mail-typed:${typedKey(identifier)}`;
    if (!withinLimit(`recover-mail-ip:${ip}`, 15, 900_000) || !withinLimit(typed, 4, 900_000)) throw tooMany('auth.too_many_attempts');
    recordHit(`recover-mail-ip:${ip}`);
    recordHit(typed);
    // The account's own limit stays silent: saying it would tell that this address belongs to that username.
    const account = `recover-mail-user:${accountKey(user, identifier)}`;
    const allowed = withinLimit(account, 4, 900_000);
    if (allowed) recordHit(account);
    if (user?.email && allowed) {
      const email = user.email;
      // Issue + send off the response path so unknown identifiers and accounts
      // without email take the same time and cannot be distinguished.
      void (async () => {
        try {
          const code = await issueEmailRecoveryCode(user);
          if (code) await sendRecoveryCodeEmail(email, user.username, code, user.locale);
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
    const typed = `recover-email-typed:${typedKey(identifier)}`;
    if (!withinLimit(`recover-email-ip:${ip}`, 20, 900_000) || !withinLimit(typed, 8, 900_000)) throw tooMany('auth.too_many_attempts');
    recordHit(`recover-email-ip:${ip}`);
    recordHit(typed);
    // Silent, as above. Six digits do not last against somebody who guesses all year, so there is a limit per day too.
    const account = `recover-email-user:${accountKey(await findUserByIdentifier(identifier), identifier)}`;
    const today = withinLimit(account, 200, 86400_000);
    if (!today) console.warn('[auth] too many recovery codes tried today for', account);
    const allowed = today && withinLimit(`${account}:now`, 8, 900_000);
    if (allowed) for (const key of [account, `${account}:now`]) recordHit(key);
    const passwordHash = await hashPassword(body.newPassword);
    if (!allowed) throw unauthorized('auth.invalid_email_code');
    const updated = await recoverAccountWithEmailCode(identifier, body.code, passwordHash);
    if (!updated) throw unauthorized('auth.invalid_email_code');
    clearLoginFailures(accountKey(updated, updated.username));
    disconnectUser(updated.id);
    return c.json(await authPayload(c, updated));
  });

  // --- Me -----------------------------------------------------------------------

  api.get('/api/me', (c) => c.json({ user: userToMe(c.get('user'), c.get('v2')) }));

  api.patch('/api/me', async (c) => {
    const user = c.get('user');
    const body = parseBody(patchMeSchema, await jsonBody(c));

    // Everything is checked before anything is saved: a refused change must not leave half of it behind.
    if (body.username !== undefined && body.username !== user.username) validateUsername(body.username);
    if (body.avatarEmoji !== undefined && !isValidAvatar(body.avatarEmoji)) throw badRequest('auth.avatar_invalid');
    if (body.avatarColor !== undefined && !(AVATAR_COLORS as readonly string[]).includes(body.avatarColor)) throw badRequest('auth.avatar_invalid');
    if (body.locale !== undefined && !(LOCALES as readonly string[]).includes(body.locale)) throw badRequest('validation.invalid');
    const displayName = cleanDisplayName(body.displayName);
    const bio = cleanLine(body.bio ?? '');
    if (bio.length > BIO_MAX) throw badRequest('validation.invalid', 'bio');
    const newAvatar = body.avatarMediaId !== undefined && body.avatarMediaId !== user.avatar_media_id;
    if (newAvatar && body.avatarMediaId) await assertOwnAvatar(body.avatarMediaId, user.id);

    if (body.username !== undefined && body.username !== user.username) {
      try {
        await exec('UPDATE users SET username = $1 WHERE id = $2', [body.username, user.id]);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') throw conflict('auth.username_taken');
        throw err;
      }
    }
    if (body.avatarEmoji !== undefined) {
      await exec('UPDATE users SET avatar_emoji = $1 WHERE id = $2', [normalizeAvatarId(body.avatarEmoji), user.id]);
    }
    if (body.avatarColor !== undefined) {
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
      // People already looking at the chat should not keep seeing the old state.
      if (body.showLastSeen !== user.show_last_seen) await emitPresence(user.id, body.showLastSeen && isOnline(user.id), true);
    }
    if (body.locale !== undefined) {
      await exec('UPDATE users SET locale = $1 WHERE id = $2', [body.locale, user.id]);
    }
    if (body.displayName !== undefined) {
      await exec('UPDATE users SET display_name = $1 WHERE id = $2', [displayName, user.id]);
    }
    if (body.bio !== undefined) await exec('UPDATE users SET bio = $1 WHERE id = $2', [bio, user.id]);
    if (body.theme !== undefined) await exec('UPDATE users SET theme = $1 WHERE id = $2', [body.theme, user.id]);
    if (newAvatar) {
      await exec('UPDATE users SET avatar_media_id = $1 WHERE id = $2', [body.avatarMediaId, user.id]);
      await releaseMedia([user.avatar_media_id]);
    }
    const fresh = await findUserById(user.id);
    if (!fresh) throw unauthorized('auth.session_expired'); // deleted from another device meanwhile
    return c.json({ user: userToMe(fresh, c.get('v2')) });
  });

  api.post('/api/me/password', async (c) => {
    const user = c.get('user');
    const body = parseBody(
      z.object({ currentPassword: z.string(), newPassword: z.string() }),
      await jsonBody(c),
    );
    if (!withinLimit(`pwchange:${user.id}`, 5, 900_000)) throw tooMany('auth.too_many_attempts');
    recordHit(`pwchange:${user.id}`); // before the slow check: see login
    if (!(await verifyPassword(body.currentPassword, user.password_hash))) throw badRequest('auth.current_password_wrong');
    validatePassword(body.newPassword);
    const passwordHash = await hashPassword(body.newPassword);
    const changed = await changePassword(user.id, passwordHash, c.get('sessionId'), userAgentOf(c));
    disconnectUser(user.id);
    return c.json({
      user: userToMe(changed.user, c.get('v2')),
      accessToken: signAccessToken(user.id, changed.user.session_epoch, changed.sessionId),
      refreshToken: changed.token,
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
    return c.json({ user: userToMe(fresh as UserRow, c.get('v2')) });
  });

  api.post('/api/me/terms', async (c) => {
    const user = c.get('user');
    parseBody(z.object({ accept: z.literal(true) }), await jsonBody(c));
    const updated = await one<UserRow>(
      // An old phone next to a new one must not take the newer acceptance back.
      `UPDATE users SET terms_accepted_at = CASE WHEN terms_version = '${LEGAL_VERSION}' THEN terms_accepted_at ELSE NOW() END,
              terms_version = CASE WHEN terms_version = '${LEGAL_VERSION}' THEN terms_version ELSE $1 END
        WHERE id = $2 RETURNING *`,
      [shownTerms(c), user.id],
    );
    return c.json({ user: userToMe(updated as UserRow, c.get('v2')) });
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
    if (!Number.isSafeInteger(id) || id <= 0) throw badRequest('validation.invalid');
    const removed = (await endSessions(pool, user.id, { only: id })) > 0;
    if (removed) disconnectSession(user.id, id);
    return c.json({ ok: true, current: removed && id === c.get('sessionId') });
  });

  api.post('/api/me/sessions/revoke-others', async (c) => {
    const user = c.get('user');
    const sessionId = c.get('sessionId');
    // Legacy tokens without a session id must refresh first: otherwise we would
    // delete every session including the caller's.
    if (sessionId === null) throw unauthorized('auth.session_expired');
    await endSessions(pool, user.id, { except: sessionId });
    disconnectOtherSessions(user.id, sessionId);
    return c.json({ ok: true });
  });

  // GDPR art. 15/20: everything tied to the account, as downloadable JSON.
  api.get('/api/me/export', async (c) => {
    const user = c.get('user');
    if (!withinLimit(`export:${user.id}`, 5, 3600_000)) throw tooMany('common.rate_limited');
    recordHit(`export:${user.id}`);
    c.header('content-disposition', `attachment; filename="pigeon-export-${user.username}.json"`);
    // The whole account is in memory for a moment: one at a time, or a few big ones would end the process.
    const mine = exporting.then(async () => JSON.stringify(await buildExport(user)));
    exporting = mine.catch(() => undefined);
    return c.body(await mine, 200, { 'content-type': 'application/json' });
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
    recordHit(`deleteacct:${user.id}`); // before the slow check: see login
    if (!(await verifyPassword(body.password, user.password_hash))) {
      throw badRequest('auth.password_wrong');
    }
    await deleteAccount(user);
    return c.json({ ok: true });
  });

  api.get('/api/me/bookmarks', async (c) => {
    return respond(c, { items: await listBookmarks(c.get('user').id, c.get('v2')) });
  });
}
