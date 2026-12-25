import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { argon2id, argon2Verify } from 'hash-wasm';
import type pg from 'pg';
import { config } from './config';
import { exec, one, toIso, toIsoRequired, tx } from './db';
import { unauthorized } from './errors';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  LEGACY_LEGAL_VERSION,
  LEGAL_VERSION,
  LOCALES,
  normalizeAvatarId,
  normalizeEmail,
  type Locale,
  type MeV2,
  type RecoveryCodesStatus,
  type ThemePreference,
  type UserV2,
} from '@pigeon/shared';
import { mediaUrl } from './media';

const scrypt = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: crypto.BinaryLike,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

// Stessi parametri di preferred_password_options() del vecchio PHP.
const ARGON2_MEMORY = 65536;
const ARGON2_ITERATIONS = 4;
const ARGON2_PARALLELISM = 2;
const ARGON2_HASH_LENGTH = 32;

// Argon2 keeps a processor busy for a moment, so it runs in a thread of its own, one password at a time:
// a burst of logins slows down the logins and not everybody's chats.
const argon2 = { argon2id, argon2Verify };
type Argon2Job = { id: number; name: keyof typeof argon2; options: object };
type Argon2Answer = { id: number; value?: unknown; error?: string };

// Kept as text because the server ships as one bundled file; the library is found next to it, in node_modules.
const ARGON2_WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const argon2 = require(workerData);
let queue = Promise.resolve();
parentPort.on('message', ({ id, name, options }) => {
  queue = queue.then(() => argon2[name](options)).then(
    (value) => parentPort.postMessage({ id, value }),
    (err) => parentPort.postMessage({ id, error: String(err && err.message) }),
  );
});`;

type Waiting = { job: Argon2Job; resolve: (value: unknown) => void; reject: (err: Error) => void };
const waiting = new Map<number, Waiting>();
let argon2Worker: Worker | null = null;
let argon2Broken = false;
let lastJob = 0;

// Only if the thread cannot run: one at a time here too, with a breath in between.
let hashingHere: Promise<unknown> = Promise.resolve();
function hashHere({ name, options }: Argon2Job): Promise<unknown> {
  const next = hashingHere
    .then(() => new Promise((resolve) => setImmediate(resolve)))
    .then(() => (argon2[name] as (options: object) => Promise<unknown>)(options));
  hashingHere = next.catch(() => undefined);
  return next;
}

function startArgon2Worker(): Worker {
  const library = createRequire(process.argv[1] ?? `${process.cwd()}/`).resolve('hash-wasm');
  const worker = new Worker(ARGON2_WORKER, { eval: true, execArgv: [], workerData: library });
  worker.on('message', ({ id, value, error }: Argon2Answer) => {
    const entry = waiting.get(id);
    waiting.delete(id);
    if (waiting.size === 0) worker.unref(); // an idle thread must not keep the process alive
    if (error === undefined) entry?.resolve(value);
    else entry?.reject(new Error(error));
  });
  const failed = (reason: unknown) => {
    if (argon2Worker !== worker) return;
    argon2Worker = null;
    argon2Broken = true;
    console.warn('[auth] password thread stopped, using the main one:', reason);
    const left = [...waiting.values()];
    waiting.clear();
    for (const { job, resolve, reject } of left) hashHere(job).then(resolve, reject);
  };
  worker.on('error', (err) => failed((err as Error).message));
  worker.on('exit', (code) => failed(`exit ${code}`));
  return worker;
}

async function runArgon2<K extends keyof typeof argon2>(name: K, options: Parameters<(typeof argon2)[K]>[0]): Promise<unknown> {
  lastJob += 1;
  const job: Argon2Job = { id: lastJob, name, options };
  if (!argon2Worker && !argon2Broken) {
    try {
      argon2Worker = startArgon2Worker();
    } catch (err) {
      argon2Broken = true;
      console.warn('[auth] no password thread, using the main one:', (err as Error).message);
    }
  }
  const worker = argon2Worker;
  if (!worker) return hashHere(job);
  return new Promise((resolve, reject) => {
    waiting.set(job.id, { job, resolve, reject });
    worker.ref();
    worker.postMessage(job);
  });
}

/** Tests check that passwords really leave the main thread. */
export const passwordThreadRunning = (): boolean => argon2Worker !== null;

export async function hashPassword(password: string): Promise<string> {
  const encoded = await runArgon2('argon2id', {
    password,
    salt: crypto.randomBytes(16),
    iterations: ARGON2_ITERATIONS,
    parallelism: ARGON2_PARALLELISM,
    memorySize: ARGON2_MEMORY,
    hashLength: ARGON2_HASH_LENGTH,
    outputType: 'encoded',
  });
  return String(encoded);
}

export function passwordNeedsRehash(stored: string): boolean {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(stored);
  if (!match) return true;
  return Number(match[1]) !== ARGON2_MEMORY
    || Number(match[2]) !== ARGON2_ITERATIONS
    || Number(match[3]) !== ARGON2_PARALLELISM;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith('$argon2')) {
    try {
      return (await runArgon2('argon2Verify', { password, hash: stored })) === true;
    } catch {
      return false;
    }
  }
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// --- Tokens -----------------------------------------------------------------

export type AccessPayload = {
  sub: number;
  epoch: number;
  /** Refresh-token row id of the session that issued this token. */
  sid?: number;
  iat: number;
  exp: number;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): string {
  return crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
}

export function signAccessToken(userId: number, epoch: number, sessionId: number | null = null, now = Date.now()): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const iat = Math.floor(now / 1000);
  const claims = { sub: userId, epoch, ...(sessionId !== null ? { sid: sessionId } : {}), iat, exp: iat + config.accessTokenTtlSeconds };
  const payload = b64url(JSON.stringify(claims));
  const signature = sign(`${header}.${payload}`);
  return `${header}.${payload}.${signature}`;
}

export function verifyAccessToken(token: string, now = Date.now()): AccessPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = sign(`${header}.${payload}`);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AccessPayload;
    if (typeof parsed.sub !== 'number' || typeof parsed.exp !== 'number') return null;
    if (parsed.sid !== undefined && typeof parsed.sid !== 'number') return null;
    if (parsed.exp * 1000 <= now) return null;
    return parsed;
  } catch {
    return null;
  }
}

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

/** Only for the password that was checked: a login still on its way while the password changes must not survive it. */
export async function issueRefreshToken(userId: number, userAgent: string, epoch: number): Promise<{ token: string; sessionId: number }> {
  const token = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400_000);
  const row = await one<{ id: number }>(
    `WITH me AS (SELECT id FROM users WHERE id = $1 AND session_epoch = $5 FOR SHARE)
     INSERT INTO refresh_tokens (user_id, token_hash, user_agent, expires_at) SELECT id, $2, $3, $4 FROM me RETURNING id`,
    [userId, sha256(token), userAgent.slice(0, 255), expiresAt, epoch],
  );
  if (!row) throw unauthorized('auth.invalid_credentials');
  return { token, sessionId: row.id };
}

/**
 * Phones lose answers all the time, so the token replaced by a refresh works until a minute after the app
 * shows that it got the new ones (two refreshes may be on their way together). A refresh sets last_used_at
 * and rotated_at to the same instant; the first use of the new tokens moves last_used_at on: see sessionIsActive().
 */
const REFRESH_GRACE_S = 60;
const IN_GRACE = `(last_used_at = rotated_at OR last_used_at > NOW() - INTERVAL '${REFRESH_GRACE_S} seconds')`;

/**
 * Always the same successor for the same token, and not computable without the server's secret.
 * So a repeated or parallel refresh gets the very same answer instead of a competing token.
 */
const successorOf = (token: string) =>
  crypto.createHmac('sha512', config.jwtSecret).update(`refresh:${token}`).digest('base64url');

export async function rotateRefreshToken(
  oldToken: string,
  userAgent: string,
): Promise<{ userId: number; refreshToken: string; sessionId: number } | null> {
  const hash = sha256(oldToken);
  const refreshToken = successorOf(oldToken);
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400_000);
  // Rotate in place with a single conditional UPDATE: the session keeps a stable
  // id (shown in "active sessions") and only one of two concurrent refreshes rotates.
  const row = await one<{ id: number; user_id: number }>(
    `UPDATE refresh_tokens
        SET token_hash = $1, user_agent = $2, last_used_at = NOW(), expires_at = $3, previous_hash = $4, rotated_at = NOW()
      WHERE token_hash = $4 AND expires_at > NOW()
      RETURNING id, user_id`,
    [sha256(refreshToken), userAgent.slice(0, 255), expiresAt, hash],
  )
    // Already rotated, but the answer may be lost: repeat it. Changes nothing, so the window never grows.
    ?? await one<{ id: number; user_id: number }>(
      `SELECT id, user_id FROM refresh_tokens
        WHERE previous_hash = $1 AND token_hash = $2 AND expires_at > NOW() AND ${IN_GRACE}`,
      [hash, sha256(refreshToken)],
    );
  if (!row) return null;
  return { userId: row.user_id, refreshToken, sessionId: row.id };
}

export async function revokeRefreshToken(token: string): Promise<{ userId: number; sessionId: number } | null> {
  const row = await one<{ id: number; user_id: number }>(
    `DELETE FROM refresh_tokens WHERE token_hash = $1 OR (previous_hash = $1 AND ${IN_GRACE}) RETURNING id, user_id`,
    [sha256(token)],
  );
  return row ? { userId: row.user_id, sessionId: row.id } : null;
}

/**
 * Ends sessions on purpose: a device signed out from afar, a new password, a deleted account. Their tokens are
 * remembered as revoked, so a device that shows up later deletes its messages. One that merely ran out keeps them.
 */
export async function endSessions(
  db: Pick<pg.ClientBase, 'query'>,
  userId: number,
  which: { only?: number; except?: number | null } = {},
): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `WITH gone AS (
       DELETE FROM refresh_tokens
        WHERE user_id = $1 AND ($2::bigint IS NULL OR id = $2) AND ($3::bigint IS NULL OR id <> $3)
        RETURNING token_hash, previous_hash
     ), noted AS (
       INSERT INTO revoked_sessions (token_hash)
       SELECT DISTINCT t.hash FROM gone, unnest(ARRAY[token_hash, previous_hash]) AS t(hash) WHERE t.hash IS NOT NULL
       ON CONFLICT DO NOTHING
     )
     SELECT COUNT(*)::int AS n FROM gone`,
    [userId, which.only ?? null, which.except ?? null],
  );
  return rows[0].n;
}

/** Whether this token belonged to a session that somebody ended on purpose. */
export async function wasRevoked(token: string): Promise<boolean> {
  return (await one('SELECT 1 FROM revoked_sessions WHERE token_hash = $1', [sha256(token)])) !== null;
}

/**
 * New password: every other session ends and every old token stops working. The caller's session stays the
 * same one with a new token, because sealed letters and notifications are tied to it.
 */
export async function changePassword(
  userId: number,
  passwordHash: string,
  sessionId: number | null,
  userAgent: string,
): Promise<{ user: UserRow; token: string; sessionId: number }> {
  const token = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400_000);
  const { user, kept } = await tx(async (client) => {
    const { rows: [updated] } = await client.query<UserRow>(
      'UPDATE users SET password_hash = $1, session_epoch = session_epoch + 1 WHERE id = $2 RETURNING *',
      [passwordHash, userId],
    );
    if (!updated) throw unauthorized('auth.session_expired');
    await endSessions(client, userId, { except: sessionId });
    const { rowCount } = await client.query(
      `UPDATE refresh_tokens
          SET token_hash = $1, user_agent = $2, expires_at = $3, last_used_at = NOW(), previous_hash = NULL, rotated_at = NULL
        WHERE id = $4 AND user_id = $5`,
      [sha256(token), userAgent.slice(0, 255), expiresAt, sessionId, userId],
    );
    return { user: updated, kept: rowCount === 1 };
  });
  if (kept) return { user, token, sessionId: sessionId as number };
  // An old token without a session, or one signed out in the meantime.
  return { user, ...(await issueRefreshToken(userId, userAgent, user.session_epoch)) };
}

// --- Recovery codes ---------------------------------------------------------
// High-entropy one-time codes (10 codes, 12 base32 chars = 60 bits each).
// Only HMAC-SHA256(userId, code) is stored, so a database leak cannot reveal
// usable codes. The codes stay valid across username changes.

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_LENGTH = 12;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatRecoveryCode(raw: string): string {
  const code = normalizeRecoveryCode(raw);
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

export function hashRecoveryCode(userId: number, code: string): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`pigeon-recovery-v1:${userId}:${normalizeRecoveryCode(code)}`)
    .digest('hex');
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    let raw = '';
    for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1) {
      raw += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
    }
    codes.add(formatRecoveryCode(raw));
  }
  return [...codes];
}

/** Replaces all of a user's recovery codes and returns the new plaintext set once. */
export async function issueRecoveryCodes(userId: number): Promise<string[]> {
  const codes = generateRecoveryCodes();
  const hashes = codes.map((code) => hashRecoveryCode(userId, code));
  await tx(async (client) => {
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
    await client.query(
      `INSERT INTO recovery_codes (user_id, code_hash)
       SELECT $1::int, unnest($2::text[])`,
      [userId, hashes],
    );
  });
  return codes;
}

export async function recoveryCodeStatus(userId: number): Promise<RecoveryCodesStatus> {
  const row = await one<{ total: number; remaining: number; created_at: Date | null }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE used_at IS NULL)::int AS remaining,
            MAX(created_at) AS created_at
       FROM recovery_codes
      WHERE user_id = $1`,
    [userId],
  );
  return {
    total: row?.total ?? 0,
    remaining: row?.remaining ?? 0,
    createdAt: toIso(row?.created_at),
  };
}

/**
 * Atomically consumes a recovery code, sets the new password hash, bumps the
 * session epoch and revokes all refresh tokens. Returns null if the code is
 * invalid/already used. The caller is responsible for hashing the new password.
 */
export async function recoverAccountWithCode(
  username: string,
  code: string,
  newPasswordHash: string,
): Promise<UserRow | null> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_CODE_LENGTH) return null;
  const user = await findUserByUsername(username);
  if (!user) return null;
  const codeHash = hashRecoveryCode(user.id, normalized);
  return tx(async (client) => {
    const consumed = await client.query(
      `UPDATE recovery_codes
          SET used_at = NOW()
        WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
        RETURNING id`,
      [user.id, codeHash],
    );
    if (consumed.rowCount !== 1) return null;
    const updated = await client.query<UserRow>(
      `UPDATE users
          SET password_hash = $1, session_epoch = session_epoch + 1
        WHERE id = $2
        RETURNING *`,
      [newPasswordHash, user.id],
    );
    await endSessions(client, user.id);
    return updated.rows[0] ?? null;
  });
}

// --- Email recovery codes ---------------------------------------------------

export const EMAIL_CODE_TTL_S = 600;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

export function normalizeEmailCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 6);
}

export function generateEmailCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashEmailCode(userId: number, email: string, code: string): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`pigeon-email-code-v1:${userId}:${normalizeEmail(email)}:${normalizeEmailCode(code)}`)
    .digest('hex');
}

export async function findUserByIdentifier(identifier: string): Promise<UserRow | null> {
  return one<UserRow>(
    `SELECT * FROM users
      WHERE LOWER(username) = LOWER($1)
         OR (email IS NOT NULL AND LOWER(email) = LOWER($1))
      LIMIT 1`,
    [identifier.trim()],
  );
}

/** Stores a fresh 6-digit recovery code (10 min TTL, 5 attempts) and returns it once. */
export async function issueEmailRecoveryCode(user: UserRow): Promise<string | null> {
  if (!user.email) return null;
  const email = normalizeEmail(user.email);
  const code = generateEmailCode();
  const codeHash = hashEmailCode(user.id, email, code);
  await tx(async (client) => {
    await client.query("DELETE FROM email_codes WHERE user_id = $1 AND purpose = 'recover' AND used_at IS NULL", [user.id]);
    await client.query(
      `INSERT INTO email_codes (user_id, purpose, code_hash, expires_at)
       VALUES ($1, 'recover', $2, NOW() + make_interval(secs => $3))`,
      [user.id, codeHash, EMAIL_CODE_TTL_S],
    );
  });
  return code;
}

/** Verifies and consumes the latest email code, then resets the password atomically. */
export async function recoverAccountWithEmailCode(
  identifier: string,
  code: string,
  newPasswordHash: string,
): Promise<UserRow | null> {
  const normalizedCode = normalizeEmailCode(code);
  if (normalizedCode.length !== 6) return null;
  const user = await findUserByIdentifier(identifier);
  if (!user || !user.email) return null;
  const codeHash = hashEmailCode(user.id, user.email, normalizedCode);
  return tx(async (client) => {
    const { rows } = await client.query<{ id: number; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts
         FROM email_codes
        WHERE user_id = $1 AND purpose = 'recover'
          AND used_at IS NULL AND expires_at > NOW()
        ORDER BY id DESC
        LIMIT 1
        FOR UPDATE`,
      [user.id],
    );
    const row = rows[0];
    if (!row || row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return null;
    const expected = Buffer.from(row.code_hash.trim());
    const provided = Buffer.from(codeHash);
    const matches = expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
    if (!matches) {
      await client.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
      return null;
    }
    await client.query('UPDATE email_codes SET used_at = NOW() WHERE id = $1', [row.id]);
    await client.query(
      "UPDATE email_codes SET used_at = NOW() WHERE user_id = $1 AND purpose = 'recover' AND used_at IS NULL",
      [user.id],
    );
    const updated = await client.query<UserRow>(
      `UPDATE users
          SET password_hash = $1, session_epoch = session_epoch + 1
        WHERE id = $2
        RETURNING *`,
      [newPasswordHash, user.id],
    );
    await endSessions(client, user.id);
    return updated.rows[0] ?? null;
  });
}

// --- Users ------------------------------------------------------------------

export type UserRow = {
  id: number;
  username: string;
  email: string | null;
  password_hash: string;
  avatar_emoji: string;
  avatar_color: string;
  notify_messages: boolean;
  notify_pigeon: boolean;
  read_receipts: boolean;
  show_last_seen: boolean;
  last_seen_at: Date | null;
  locale: string;
  is_admin: boolean;
  session_epoch: number;
  terms_version: string | null;
  terms_accepted_at: Date | null;
  created_at: Date;
  display_name: string | null;
  bio: string;
  avatar_media_id: number | null;
  theme: ThemePreference;
};

/** Version 1 apps can only show the old text, so for them having accepted that one is enough. */
export const hasAcceptedTerms = (row: Pick<UserRow, 'terms_version'>, v2: boolean): boolean =>
  row.terms_version === LEGAL_VERSION || (!v2 && row.terms_version === LEGACY_LEGAL_VERSION);

export function userToMe(row: UserRow, v2: boolean): MeV2 {
  return {
    id: row.id,
    username: row.username,
    email: row.email ?? null,
    avatarEmoji: normalizeAvatarId(row.avatar_emoji),
    avatarColor: row.avatar_color,
    notifyMessages: row.notify_messages,
    notifyPigeon: row.notify_pigeon,
    readReceipts: row.read_receipts,
    showLastSeen: row.show_last_seen,
    locale: (LOCALES as readonly string[]).includes(row.locale) ? (row.locale as Locale) : 'it',
    isAdmin: row.is_admin,
    createdAt: toIsoRequired(row.created_at),
    termsVersion: row.terms_version ?? null,
    termsAcceptedAt: toIso(row.terms_accepted_at),
    needsTermsAcceptance: !hasAcceptedTerms(row, v2),
    displayName: row.display_name,
    bio: row.bio,
    theme: row.theme,
    avatarUrl: avatarUrl(row.avatar_media_id, row.id),
  };
}

export function publicUser(row: { id: number; username: string; avatar_emoji: string; avatar_color: string }) {
  return {
    id: row.id,
    username: row.username,
    avatarEmoji: normalizeAvatarId(row.avatar_emoji),
    avatarColor: row.avatar_color,
  };
}

export function avatarUrl(mediaId: number | null | undefined, viewerId: number): string | null {
  return mediaId ? mediaUrl(mediaId, viewerId) : null;
}

/** Columns toUserV2 needs, for queries that do not select the whole user row. */
export type UserCardRow = {
  id: number;
  username: string;
  avatar_emoji: string;
  avatar_color: string;
  display_name: string | null;
  avatar_media_id: number | null;
  bio?: string;
};

/** What `viewerId` sees of somebody: avatar URLs are signed for the viewer. */
export function toUserV2(row: UserCardRow, viewerId: number): UserV2 {
  return {
    ...publicUser(row),
    displayName: row.display_name,
    avatarUrl: avatarUrl(row.avatar_media_id, viewerId),
    ...(row.bio !== undefined ? { bio: row.bio } : {}),
  };
}

/** Name shown in notifications and system messages. */
export function displayNameOf(row: { username: string; display_name: string | null }): string {
  return row.display_name || row.username;
}

export async function findUserById(id: number): Promise<UserRow | null> {
  return one<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
}

export async function findUserByUsername(username: string): Promise<UserRow | null> {
  return one<UserRow>(
    'SELECT * FROM users WHERE LOWER(username) = LOWER($1)',
    [username],
  );
}

export { AVATAR_COLORS, AVATAR_IDS };

// --- Hono context types -------------------------------------------------------

export type AppEnv = {
  Variables: {
    user: UserRow;
    ip: string;
    /** Pigeon 2 client (X-Pigeon-Client header): understands groups and rich messages. */
    v2: boolean;
    /** id of the refresh-token session behind the access token (null for old tokens) */
    sessionId: number | null;
  };
};

export function bearerToken(header: string | undefined | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

/** `issuedAt` (the token's iat): a token from after the last refresh proves that its answer arrived. */
export async function sessionIsActive(userId: number, sessionId: number, issuedAt?: number): Promise<boolean> {
  const row = await one<{ arrived: boolean | null }>(
    `SELECT last_used_at = rotated_at AND $3::bigint >= FLOOR(EXTRACT(EPOCH FROM rotated_at)) AS arrived
       FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND expires_at > NOW()`,
    [sessionId, userId, issuedAt ?? null],
  );
  if (row?.arrived) await exec('UPDATE refresh_tokens SET last_used_at = NOW() WHERE id = $1 AND last_used_at = rotated_at', [sessionId]);
  return Boolean(row);
}

export async function resolveAccessToken(token: string): Promise<{ user: UserRow; sessionId: number | null }> {
  const payload = verifyAccessToken(token);
  if (!payload) throw unauthorized('auth.session_expired');
  const user = await findUserById(payload.sub);
  if (!user || user.session_epoch !== payload.epoch) throw unauthorized('auth.session_expired');
  if (payload.sid !== undefined) {
    // Tokens are tied to a refresh-token session: revoking/logging out that
    // session invalidates its access token immediately, not just at expiry.
    if (!(await sessionIsActive(user.id, payload.sid, payload.iat))) throw unauthorized('auth.session_expired');
  }
  return { user, sessionId: payload.sid ?? null };
}

// Presence is only stored for users who opted in, and written at most every
// few minutes to keep it cheap.
const lastSeenWrites = new Map<number, number>();
const LAST_SEEN_THROTTLE_MS = 5 * 60_000;

export async function touchLastSeen(userId: number, now = Date.now()): Promise<void> {
  const previous = lastSeenWrites.get(userId) ?? 0;
  if (now - previous < LAST_SEEN_THROTTLE_MS) return;
  lastSeenWrites.set(userId, now);
  await exec('UPDATE users SET last_seen_at = NOW() WHERE id = $1 AND show_last_seen', [userId]);
}
