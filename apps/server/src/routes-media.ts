import fs, { type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import type { Hono, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AVATAR_MAX_BYTES, FILE_MAX_BYTES, IMAGE_MAX_BYTES, THUMB_MAX_BYTES, VIDEO_MAX_BYTES } from '@pigeon/shared';
import type { AppEnv } from './auth';
import { config } from './config';
import { one } from './db';
import { ApiError, badRequest, notFound, tooMany, unauthorized } from './errors';
import { drain, intParam } from './http';
import {
  commitUpload,
  contentDisposition,
  deleteMediaFiles,
  discardUpload,
  mediaAttachment,
  mediaFileSize,
  newStorageKey,
  openMediaFile,
  parseRange,
  partPath,
  safeFileName,
  saveMediaFile,
  sniffMedia,
  verifyMediaToken,
  type MediaRow,
} from './media';
import { mediaForViewer, reserveUpload } from './media-store';
import { boundaryOf, readMultipart, type PartSink } from './multipart';
import { recordHit, withinLimit } from './ratelimit';

const UPLOAD_LIMITS = { image: IMAGE_MAX_BYTES, video: VIDEO_MAX_BYTES, file: FILE_MAX_BYTES, avatar: AVATAR_MAX_BYTES } as const;
type UploadKind = keyof typeof UPLOAD_LIMITS;
const FORM_OVERHEAD = 64 * 1024; // boundaries, headers and the small text fields
const FIELD_MAX_BYTES = 256;
const HEAD_BYTES = 32;

const tooLarge = () => new ApiError(413, 'media.too_large');
const unsupported = () => new ApiError(415, 'media.unsupported');

/** One file being written to disk chunk by chunk, keeping only its first bytes in memory. */
class DiskUpload {
  readonly key = newStorageKey();
  size = 0;
  head: Buffer = Buffer.alloc(0);
  fileName: string | null = null;
  private handle: FileHandle | null = null;

  constructor(private readonly maxBytes: number) {}

  async open(fileName: string): Promise<PartSink> {
    this.fileName = fileName;
    const handle = await fs.open(await partPath(this.key), 'wx');
    this.handle = handle;
    return {
      write: async (chunk) => {
        this.size += chunk.length;
        if (this.size > this.maxBytes) throw tooLarge();
        if (this.head.length < HEAD_BYTES) this.head = Buffer.concat([this.head, chunk.subarray(0, HEAD_BYTES)]);
        for (let done = 0; done < chunk.length;) done += (await handle.write(chunk, done)).bytesWritten;
      },
      end: () => this.close(),
    };
  }

  private async close(): Promise<void> {
    const handle = this.handle;
    this.handle = null;
    await handle?.close();
  }

  /** Removes whatever was not committed. */
  async discard(): Promise<void> {
    await this.close().catch(() => undefined);
    await discardUpload(this.key);
  }
}

function intField(fields: Map<string, string>, name: string, max: number): number | null {
  const raw = fields.get(name);
  if (raw === undefined || raw === '') return null;
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value) || value < 0 || value > max) throw badRequest('media.invalid', name);
  return value;
}

/** Type to store: what the bytes say for things shown inside the app, a neutral one for files. */
function checkType(kind: UploadKind, head: Buffer): string {
  if (kind === 'file') return 'application/octet-stream';
  const sniffed = sniffMedia(head);
  if (sniffed?.kind !== (kind === 'video' ? 'video' : 'image')) throw unsupported();
  return sniffed.mime;
}

async function receive(kind: UploadKind, userId: number, source: Readable, boundary: string): Promise<MediaRow> {
  const file = new DiskUpload(UPLOAD_LIMITS[kind]);
  const thumb = new DiskUpload(THUMB_MAX_BYTES);
  const fields = new Map<string, string>();
  const committed: string[] = [];
  try {
    await readMultipart(source.iterator({ destroyOnReturn: false }), boundary, async ({ name, fileName }) => {
      if (name === 'file' || name === 'thumb') {
        const target = name === 'file' ? file : thumb;
        if (target.fileName !== null) throw badRequest('media.invalid', `duplicate ${name}`);
        return target.open(fileName ?? '');
      }
      let value: Buffer = Buffer.alloc(0);
      return {
        write: async (chunk) => {
          value = Buffer.concat([value, chunk]);
          if (value.length > FIELD_MAX_BYTES) throw badRequest('media.invalid', name);
        },
        end: async () => void fields.set(name, value.toString('utf8')),
      };
    });
    if (file.size === 0) throw badRequest('media.invalid', 'file missing');
    const mime = checkType(kind, file.head);
    const hasThumb = thumb.size > 0 && (kind === 'image' || kind === 'video');
    if (hasThumb && sniffMedia(thumb.head)?.kind !== 'image') throw unsupported();
    const width = intField(fields, 'width', 20_000);
    const height = intField(fields, 'height', 20_000);
    const durationMs = intField(fields, 'durationMs', 24 * 3600_000) ?? 0;

    for (const upload of hasThumb ? [file, thumb] : [file]) {
      await commitUpload(upload.key);
      committed.push(upload.key);
    }
    const name = safeFileName(file.fileName);
    const row = await one<MediaRow>(
      `INSERT INTO media (user_id, kind, mime, size_bytes, duration_ms, storage_key, width, height, file_name, thumb_key, thumb_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [userId, kind, mime, file.size, kind === 'video' ? durationMs : 0, file.key, width || null, height || null,
        kind === 'file' ? (name ?? 'file') : name, hasThumb ? thumb.key : null, hasThumb ? thumb.size : 0],
    );
    return row as MediaRow;
  } catch (err) {
    await deleteMediaFiles(committed);
    throw err;
  } finally {
    await Promise.all([file.discard(), thumb.discard()]);
  }
}

const VOICE_MIME_TYPES = new Set([
  'audio/webm', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/3gpp',
]);
const VOICE_MAX_DURATION_MS = 5 * 60_000;

export function registerMediaRoutes(api: Hono<AppEnv>): void {
  api.post('/api/media', async (c) => {
    const user = c.get('user');
    const body = c.req.raw.body;
    if (!body) throw badRequest('media.invalid', 'empty body');
    const source = Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
    let release: (() => void) | null = null;
    try {
      const kind = (c.req.query('kind') ?? '') as UploadKind;
      if (!Object.hasOwn(UPLOAD_LIMITS, kind)) throw badRequest('media.invalid', 'kind');
      const boundary = boundaryOf(c.req.header('content-type'));
      const limit = UPLOAD_LIMITS[kind] + (kind === 'image' || kind === 'video' ? THUMB_MAX_BYTES : 0) + FORM_OVERHEAD;
      const announced = Number(c.req.header('content-length') ?? limit);
      if (!(announced <= limit)) throw tooLarge();
      if (!withinLimit(`upload:${user.id}`, 200, 3600_000)) throw tooMany('common.rate_limited');
      recordHit(`upload:${user.id}`);
      release = await reserveUpload(user.id, announced);
      return c.json({ media: mediaAttachment(await receive(kind, user.id, source, boundary), user.id) }, 201);
    } catch (err) {
      await drain(source);
      throw err;
    } finally {
      release?.();
    }
  });

  const voiceMax = config.voiceMaxBytes + FORM_OVERHEAD;
  // Before anything is read: voice notes are held in memory, so only a few at a time may be on their way.
  const voiceGate: MiddlewareHandler<AppEnv> = async (c, next) => {
    const user = c.get('user');
    if (!withinLimit(`voice:${user.id}`, 60, 3600_000)) throw tooMany('common.rate_limited');
    recordHit(`voice:${user.id}`);
    const announced = Number(c.req.header('content-length') ?? voiceMax);
    const release = await reserveUpload(user.id, Math.min(announced || voiceMax, voiceMax));
    try {
      await next();
    } finally {
      release();
    }
  };
  const voiceLimit = bodyLimit({
    maxSize: voiceMax,
    onError: (c) => {
      c.header('connection', 'close'); // see drain()
      throw badRequest('chat.voice_too_large');
    },
  });

  // Voice notes are small, so they can be read in one go.
  api.post('/api/media/voice', voiceGate, voiceLimit, async (c) => {
    const user = c.get('user');
    const form = await c.req.parseBody().catch(() => { throw badRequest('chat.voice_invalid'); });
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
    return c.json({ media: { id: (row as { id: number }).id, durationMs, mime } }, 201);
  });

  // No session here: the signature says who the link was made for.
  api.get('/api/media/:id', async (c) => {
    const mediaId = intParam(c.req.param('id'), 'common.not_found');
    const viewer = verifyMediaToken(mediaId, { v: c.req.query('v'), exp: c.req.query('exp'), sig: c.req.query('sig') });
    if (viewer === null) throw unauthorized('auth.required');
    const row = await mediaForViewer(mediaId, viewer);
    const wantsThumb = c.req.query('thumb') === '1';
    const key = wantsThumb ? row?.thumb_key : row?.storage_key;
    const size = key ? await mediaFileSize(key) : null;
    if (!row || !key || !size) throw notFound('common.not_found');

    const headers: Record<string, string> = {
      // Thumbs were checked to be images; decoders find out which kind by themselves.
      'content-type': wantsThumb ? 'image/jpeg' : row.mime,
      'content-disposition': row.kind === 'file' ? contentDisposition('attachment', row.file_name) : 'inline',
      'cache-control': 'private, max-age=3600, immutable',
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
      // Even if a browser were tricked into opening a file as a page, nothing in it would run.
      'content-security-policy': "default-src 'none'; sandbox",
    };
    const range = parseRange(c.req.header('range'), size);
    if (range === 'invalid') return c.body(null, 416, { 'content-range': `bytes */${size}` });
    const { start, end } = range ?? { start: 0, end: size - 1 };
    headers['content-length'] = String(end - start + 1);
    if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
    const stream = Readable.toWeb(openMediaFile(key, start, end)) as ReadableStream;
    return c.body(stream, range ? 206 : 200, headers);
  });
}
