import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { argon2id, argon2Verify } from 'hash-wasm';
import { config } from './config';
import { exec, one, toIsoRequired } from './db';
import { unauthorized } from './errors';
import { AVATAR_COLORS, AVATAR_IDS, LOCALES, normalizeAvatarId, type Locale, type Me } from '@pigeon/shared';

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

export async function hashPassword(password: string): Promise<string> {
  const encoded = await argon2id({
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
      return await argon2Verify({ password, hash: stored });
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
  iat: number;
  exp: number;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): string {
  return crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
}

export function signAccessToken(userId: number, epoch: number, now = Date.now()): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const iat = Math.floor(now / 1000);
  const payload = b64url(JSON.stringify({ sub: userId, epoch, iat, exp: iat + config.accessTokenTtlSeconds }));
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
    if (parsed.exp * 1000 <= now) return null;
    return parsed;
  } catch {
    return null;
  }
}

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

export async function issueRefreshToken(userId: number, userAgent: string): Promise<string> {
  const token = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400_000);
  await exec(
    'INSERT INTO refresh_tokens (user_id, token_hash, user_agent, expires_at) VALUES ($1, $2, $3, $4)',
    [userId, sha256(token), userAgent.slice(0, 255), expiresAt],
  );
  return token;
}

export async function rotateRefreshToken(oldToken: string, userAgent: string): Promise<{ userId: number; refreshToken: string } | null> {
  const hash = sha256(oldToken);
  const row = await one<{ id: number; user_id: number; expires_at: Date }>(
    'SELECT id, user_id, expires_at FROM refresh_tokens WHERE token_hash = $1',
    [hash],
  );
  if (!row) return null;
  await exec('DELETE FROM refresh_tokens WHERE id = $1', [row.id]);
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  const refreshToken = await issueRefreshToken(row.user_id, userAgent);
  return { userId: row.user_id, refreshToken };
}

export async function revokeRefreshToken(token: string): Promise<void> {
  await exec('DELETE FROM refresh_tokens WHERE token_hash = $1', [sha256(token)]);
}

export async function revokeAllRefreshTokens(userId: number): Promise<void> {
  await exec('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]);
}

// --- Users ------------------------------------------------------------------

export type UserRow = {
  id: number;
  username: string;
  password_hash: string;
  avatar_emoji: string;
  avatar_color: string;
  notify_messages: boolean;
  notify_pigeon: boolean;
  read_receipts: boolean;
  locale: string;
  is_admin: boolean;
  session_epoch: number;
  created_at: Date;
};

export function userToMe(row: UserRow): Me {
  return {
    id: row.id,
    username: row.username,
    avatarEmoji: normalizeAvatarId(row.avatar_emoji),
    avatarColor: row.avatar_color,
    notifyMessages: row.notify_messages,
    notifyPigeon: row.notify_pigeon,
    readReceipts: row.read_receipts,
    locale: (LOCALES as readonly string[]).includes(row.locale) ? (row.locale as Locale) : 'it',
    isAdmin: row.is_admin,
    createdAt: toIsoRequired(row.created_at),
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
  };
};

export function bearerToken(header: string | undefined | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

export async function resolveAccessToken(token: string): Promise<UserRow> {
  const payload = verifyAccessToken(token);
  if (!payload) throw unauthorized('auth.session_expired');
  const user = await findUserById(payload.sub);
  if (!user || user.session_epoch !== payload.epoch) throw unauthorized('auth.session_expired');
  return user;
}
