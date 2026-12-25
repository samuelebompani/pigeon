// Helpers shared by every route module.
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from './auth';
import { getChatForUser, type ChatAccess } from './chat-service';
import { legacyPayload } from './client-version';
import { badRequest, notFound } from './errors';

export type { AppEnv };

export function parseBody<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest('validation.invalid', issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid body');
  }
  return result.data;
}

/** Postgres rejects NUL and unpaired surrogates, which JSON allows: they would turn into a 500. */
const UNSTORABLE = /\\u(0000|d[89a-f])/i;
const cleanString = (_key: string, value: unknown) =>
  typeof value === 'string' ? Buffer.from(value.replaceAll('\0', ''), 'utf8').toString('utf8') : value;

export async function jsonBody(c: { req: { text: () => Promise<string> } }): Promise<unknown> {
  // A phone that loses its connection halfway is not an error of the server.
  const text = await c.req.text().catch(() => {
    throw badRequest('validation.invalid', 'incomplete body');
  });
  try {
    return UNSTORABLE.test(text) ? JSON.parse(text, cleanString) : JSON.parse(text);
  } catch {
    return null;
  }
}

/** Largest id a request may name: chats and users use INTEGER columns. */
export const MAX_ID = 2_147_483_647;

export function intParam(value: string | undefined, code: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > MAX_ID) throw notFound(code);
  return n;
}

/** Real client IP behind Caddy: the proxy appends the peer as the last X-Forwarded-For entry. */
export function clientIp(header: string | undefined): string {
  const parts = (header ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : 'local';
}

/** Names and bios: one line, without control or direction-overriding characters. */
export function cleanLine(raw: string): string {
  const line = raw.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/ {2,}/g, ' ').trim();
  // Only invisible characters: a name nobody could see.
  return /[^\p{Cf}\s\u115f\u1160\u2800\u3164]/u.test(line) ? line : '';
}

/** The chat in the URL, if the caller is in it. v1 apps cannot show a group, so for them it does not exist. */
export async function loadChat(c: Context<AppEnv>): Promise<ChatAccess> {
  const access = await getChatForUser(intParam(c.req.param('id'), 'chat.not_found'), c.get('user').id);
  if (access.chat.kind === 'group' && !c.get('v2')) throw notFound('chat.not_found');
  return access;
}

/** JSON response for payloads containing messages: v1 apps get text instead of kinds they cannot draw. */
export function respond(c: Context<AppEnv>, payload: object, status: 200 | 201 = 200) {
  return c.json(c.get('v2') ? payload : legacyPayload(payload, c.get('user').locale), status);
}

const DRAIN_TIMEOUT_MS = 2 * 60_000;

/**
 * Reads and drops the rest of a request that was refused. When a body is left unread, the HTTP
 * server cuts the connection half a second after answering: a phone still uploading shows
 * "network error" instead of the reason, and behind the proxy somebody else's request may
 * already be using that connection.
 */
export async function drain(source: Readable): Promise<void> {
  source.resume();
  await finished(source, { signal: AbortSignal.timeout(DRAIN_TIMEOUT_MS) }).catch(() => undefined);
}

/** Same, for a request refused before anything started reading it (no session, too large...). */
export async function drainUnread(request: Request): Promise<void> {
  if (request.method === 'GET' || request.method === 'HEAD' || !request.body || request.bodyUsed || request.body.locked) return;
  await drain(Readable.fromWeb(request.body as NodeReadableStream<Uint8Array>));
}
