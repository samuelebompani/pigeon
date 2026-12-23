import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config';

/** Signed media URLs stay valid for an hour; players may retry within that. */
export const MEDIA_TOKEN_TTL_S = 3600;

const KEY_PATTERN = /^[a-f0-9]{48}$/;

function mediaSignature(mediaId: number, viewerId: number, exp: number): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`pigeon-media-v1:${mediaId}:${viewerId}:${exp}`)
    .digest('base64url');
}

/** Per-viewer signed URL (short-lived, avoids putting access tokens in URLs/logs). */
export function mediaUrl(mediaId: number, viewerId: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + MEDIA_TOKEN_TTL_S;
  const sig = mediaSignature(mediaId, viewerId, exp);
  return `/api/media/${mediaId}?v=${viewerId}&exp=${exp}&sig=${sig}`;
}

/** Returns the viewer id the URL was signed for, or null if invalid/expired/tampered. */
export function verifyMediaToken(
  mediaId: number,
  query: { v?: string; exp?: string; sig?: string },
  now = Date.now(),
): number | null {
  const viewerId = Number(query.v);
  const exp = Number(query.exp);
  if (!Number.isInteger(viewerId) || viewerId <= 0) return null;
  if (!Number.isInteger(exp) || exp * 1000 <= now) return null;
  const expected = mediaSignature(mediaId, viewerId, exp);
  const provided = query.sig ?? '';
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return viewerId;
}

export function newStorageKey(): string {
  return crypto.randomBytes(24).toString('hex');
}

function mediaPath(storageKey: string): string {
  if (!KEY_PATTERN.test(storageKey)) throw new Error('invalid storage key');
  return path.join(path.resolve(config.uploadDir), storageKey);
}

export async function saveMediaFile(storageKey: string, data: Buffer): Promise<void> {
  await fs.mkdir(path.resolve(config.uploadDir), { recursive: true });
  await fs.writeFile(mediaPath(storageKey), data);
}

export async function readMediaFile(storageKey: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(mediaPath(storageKey));
  } catch {
    return null;
  }
}

export async function deleteMediaFiles(storageKeys: string[]): Promise<void> {
  await Promise.all(
    storageKeys.map((key) => fs.unlink(mediaPath(key)).catch(() => undefined)),
  );
}
