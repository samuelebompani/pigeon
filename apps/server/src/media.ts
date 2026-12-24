import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { MediaAttachment, MediaKind } from '@pigeon/shared';
import { config } from './config';

/**
 * Signed media URLs live between one and two of these periods. Expiries are aligned
 * to the period so the same viewer keeps getting the same URL, which is what lets
 * browsers and image components cache avatars and photos.
 */
export const MEDIA_TOKEN_TTL_S = 3600;

const KEY_PATTERN = /^[a-f0-9]{48}$/;
const PART_SUFFIX = '.part';

function mediaSignature(mediaId: number, viewerId: number, exp: number): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`pigeon-media-v1:${mediaId}:${viewerId}:${exp}`)
    .digest('base64url');
}

/** Per-viewer signed URL (short-lived, avoids putting access tokens in URLs/logs). */
export function mediaUrl(mediaId: number, viewerId: number, now = Date.now()): string {
  const exp = (Math.floor(now / 1000 / MEDIA_TOKEN_TTL_S) + 2) * MEDIA_TOKEN_TTL_S;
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

export type MediaRow = {
  id: number;
  user_id: number;
  kind: MediaKind | 'voice' | 'avatar';
  mime: string;
  size_bytes: number;
  duration_ms: number;
  storage_key: string;
  width: number | null;
  height: number | null;
  file_name: string | null;
  thumb_key: string | null;
};

export function mediaAttachment(
  row: Pick<MediaRow, 'id' | 'kind' | 'mime' | 'size_bytes' | 'duration_ms' | 'width' | 'height' | 'file_name' | 'thumb_key'>,
  viewerId: number,
): MediaAttachment {
  const url = mediaUrl(row.id, viewerId);
  return {
    mediaId: row.id,
    // Avatars go through the same endpoint and are shown back as plain images.
    kind: row.kind === 'avatar' || row.kind === 'voice' ? 'image' : row.kind,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    url,
    thumbUrl: row.thumb_key ? `${url}&thumb=1` : null,
    width: row.width,
    height: row.height,
    durationMs: row.duration_ms,
    fileName: row.file_name,
  };
}

export function newStorageKey(): string {
  return crypto.randomBytes(24).toString('hex');
}

function mediaPath(storageKey: string): string {
  if (!KEY_PATTERN.test(storageKey)) throw new Error('invalid storage key');
  return path.join(path.resolve(config.uploadDir), storageKey);
}

/** Where an upload is written until it has been checked; commitUpload gives it its final name. */
export async function partPath(storageKey: string): Promise<string> {
  await fs.mkdir(path.resolve(config.uploadDir), { recursive: true });
  return mediaPath(storageKey) + PART_SUFFIX;
}

export async function commitUpload(storageKey: string): Promise<void> {
  await fs.rename(mediaPath(storageKey) + PART_SUFFIX, mediaPath(storageKey));
}

export async function discardUpload(storageKey: string): Promise<void> {
  await fs.unlink(mediaPath(storageKey) + PART_SUFFIX).catch(() => undefined);
}

/** Uploads cut short by a crash or restart leave partial files behind: drop them on boot. */
export async function cleanPartialUploads(): Promise<void> {
  const dir = path.resolve(config.uploadDir);
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  await Promise.all(
    names.filter((name) => name.endsWith(PART_SUFFIX)).map((name) => fs.unlink(path.join(dir, name)).catch(() => undefined)),
  );
}

export async function saveMediaFile(storageKey: string, data: Buffer): Promise<void> {
  await fs.mkdir(path.resolve(config.uploadDir), { recursive: true });
  await fs.writeFile(mediaPath(storageKey), data);
}

export async function mediaFileSize(storageKey: string): Promise<number | null> {
  try {
    return (await fs.stat(mediaPath(storageKey))).size;
  } catch {
    return null;
  }
}

export function openMediaFile(storageKey: string, start: number, end: number): Readable {
  return createReadStream(mediaPath(storageKey), { start, end });
}

/** Accepts storage keys and thumb keys (null entries are skipped). */
export async function deleteMediaFiles(storageKeys: Array<string | null>): Promise<void> {
  await Promise.all(
    storageKeys
      .filter((key): key is string => key !== null)
      .map((key) => fs.unlink(mediaPath(key)).catch(() => undefined)),
  );
}

/** Bytes an unprivileged process can still write next to the uploads. */
export const freeDiskBytes = async (): Promise<number> => (await diskSpace()).free;

/** The disk the uploads are on, which the database shares. */
export async function diskSpace(): Promise<{ free: number; total: number }> {
  const dir = path.resolve(config.uploadDir);
  await fs.mkdir(dir, { recursive: true });
  const stats = await fs.statfs(dir);
  return { free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize };
}

/** Real type from the first bytes: the MIME type sent by the client is never trusted. */
export function sniffMedia(head: Buffer): { kind: 'image' | 'video'; mime: string } | null {
  const ascii = (from: number, to: number) => head.toString('latin1', from, to);
  if (head.length < 12) return null;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' };
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'image', mime: 'image/png' };
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return { kind: 'image', mime: 'image/gif' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp' };
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return { kind: 'image', mime: 'image/avif' };
    // HEIC shares the container but browsers cannot show it: the app converts before uploading.
    if (/^(hei|hev|mif1|msf1|M4A|M4B)/.test(brand)) return null;
    return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' };
  }
  if (head.readUInt32BE(0) === 0x1a45dfa3) return { kind: 'video', mime: 'video/webm' };
  return null;
}

/** Display name for a download: no path, no control or direction-changing characters. */
export function safeFileName(raw: string | undefined | null): string | null {
  const base = (raw ?? '').split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[\p{Cc}\p{Cf}"<>|:*?]/gu, '').trim().replace(/^\.+/, '');
  if (clean === '') return null;
  if (clean.length <= 200) return clean;
  const ext = /\.[^.]{1,10}$/.exec(clean)?.[0] ?? '';
  return clean.slice(0, 200 - ext.length) + ext;
}

export function contentDisposition(type: 'inline' | 'attachment', fileName: string | null): string {
  if (!fileName) return type;
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
  // The round trip repairs lone surrogates: a file name cut in the middle of an emoji would make encodeURIComponent throw.
  const encoded = encodeURIComponent(Buffer.from(fileName, 'utf8').toString('utf8'))
    .replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Parses a single `bytes=` range. null = serve everything, 'invalid' = 416. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  // Several ranges at once are legal to ignore, and no player needs them.
  if (!match || (match[1] === '' && match[2] === '')) return null;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    return suffix === 0 ? 'invalid' : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || (match[2] !== '' && Number(match[2]) < start)) return 'invalid';
  return { start, end };
}
