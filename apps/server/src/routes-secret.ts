import type { Hono } from 'hono';
import { z } from 'zod';
import { tooMany } from './errors';
import { intParam, jsonBody, parseBody, type AppEnv } from './http';
import { recordHit, withinLimit } from './ratelimit';
import {
  acceptSecretChat,
  ackEnvelopes,
  closeSecretChat,
  listEnvelopes,
  listSecretChats,
  requestSecretChat,
  sendEnvelope,
} from './secret';

const requestSchema = z.object({ username: z.string().min(1).max(40), publicKey: z.string().max(64) });
const acceptSchema = z.object({ publicKey: z.string().max(64) });
const envelopeSchema = z.object({
  counter: z.number().int().min(0).max(2_147_483_647),
  nonce: z.string().max(64),
  ciphertext: z.string().max(20_000),
});
const ackSchema = z.object({ upToId: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });

function limit(key: string, max: number, windowMs: number): void {
  if (!withinLimit(key, max, windowMs)) throw tooMany();
  recordHit(key);
}

export function registerSecretRoutes(api: Hono<AppEnv>): void {
  const chatId = (value: string | undefined) => intParam(value, 'secret.not_found');

  api.get('/api/secret', async (c) => c.json({ chats: await listSecretChats(c.get('user').id, c.get('sessionId')) }));

  api.post('/api/secret', async (c) => {
    const user = c.get('user');
    const body = parseBody(requestSchema, await jsonBody(c));
    limit(`secret-new:${user.id}`, 20, 3600_000);
    return c.json({ chat: await requestSecretChat(user, c.get('sessionId'), body.username, body.publicKey) });
  });

  api.post('/api/secret/:id/accept', async (c) => {
    const body = parseBody(acceptSchema, await jsonBody(c));
    return c.json({ chat: await acceptSecretChat(c.get('user'), c.get('sessionId'), chatId(c.req.param('id')), body.publicKey) });
  });

  api.delete('/api/secret/:id', async (c) => {
    await closeSecretChat(c.get('user').id, chatId(c.req.param('id')));
    return c.json({ ok: true });
  });

  api.get('/api/secret/:id/envelopes', async (c) => {
    const after = Number(c.req.query('after') ?? 0);
    const from = Number.isSafeInteger(after) && after > 0 ? after : 0;
    return c.json(await listEnvelopes(c.get('user').id, c.get('sessionId'), chatId(c.req.param('id')), from));
  });

  api.post('/api/secret/:id/envelopes', async (c) => {
    const user = c.get('user');
    const body = parseBody(envelopeSchema, await jsonBody(c));
    limit(`secret-send:${user.id}`, 30, 10_000);
    return c.json({ envelope: await sendEnvelope(user.id, c.get('sessionId'), chatId(c.req.param('id')), body) });
  });

  api.post('/api/secret/:id/ack', async (c) => {
    const body = parseBody(ackSchema, await jsonBody(c));
    await ackEnvelopes(c.get('user').id, c.get('sessionId'), chatId(c.req.param('id')), body.upToId);
    return c.json({ ok: true });
  });
}
