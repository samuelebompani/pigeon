import type { Hono } from 'hono';
import { z } from 'zod';
import type { NestPayload } from '@pigeon/shared';
import { getChatForUser, getPigeonState } from './chat-service';
import { listDovecote } from './dovecote';
import { badRequest, notFound, tooMany } from './errors';
import { intParam, jsonBody, parseBody, type AppEnv } from './http';
import {
  acceptPigeon,
  cancelPigeon,
  feedPigeon,
  petPigeon,
  renamePigeon,
  requestPigeon,
  setScenery,
  stylePigeon,
  submitScore,
} from './pigeon-service';
import { buildProgress, chatBlocked, listDiary } from './progress';
import { recordHit, withinLimit } from './ratelimit';

const pigeonSchema = z.object({
  action: z.enum(['request', 'accept', 'decline', 'cancel', 'feed', 'style', 'pet', 'scenery', 'rename']),
  style: z.record(z.string(), z.unknown()).optional(),
  poolId: z.number().int().positive().max(2_147_483_647).optional(),
  scenery: z.string().max(24).optional(),
  name: z.string().max(100).optional(),
}).passthrough();

const scoreSchema = z.object({ score: z.number() });

/** Every action is broadcast to the chat, so a stuck button must not flood the others. */
function limitNest(userId: number): void {
  const key = `nest:${userId}`;
  if (!withinLimit(key, 60, 60_000)) throw tooMany();
  recordHit(key);
}

export function registerNestRoutes(api: Hono<AppEnv>): void {
  // The shared dovecote is global: every logged-in user sees the same candidates.
  api.get('/api/dovecote', async (c) => c.json({ pigeons: await listDovecote() }));

  api.get('/api/chats/:id/nest', async (c) => {
    const user = c.get('user');
    const { chat } = await getChatForUser(intParam(c.req.param('id'), 'chat.not_found'), user.id);
    const [pigeon, progressFor] = await Promise.all([getPigeonState(chat.id, user.id), buildProgress(chat.id)]);
    const progress = progressFor ? progressFor(user.id) : null;
    // In a blocked chat nothing can be done, so nothing is asked.
    if (progress && (await chatBlocked(chat))) {
      progress.errand = null;
      progress.canPet = false;
    }
    const payload: NestPayload = { pigeon, progress };
    if (!progress) payload.candidates = await listDovecote();
    return c.json(payload);
  });

  api.get('/api/chats/:id/diary', async (c) => {
    const { chat } = await getChatForUser(intParam(c.req.param('id'), 'chat.not_found'), c.get('user').id);
    const before = Number(c.req.query('before'));
    return c.json(await listDiary(chat.id, Number.isSafeInteger(before) && before > 0 ? before : null));
  });

  api.post('/api/chats/:id/games/:game/score', async (c) => {
    const user = c.get('user');
    const chatId = intParam(c.req.param('id'), 'chat.not_found');
    const game = c.req.param('game');
    if (game !== 'crumbs' && game !== 'race') throw notFound('game.not_found');
    const body = parseBody(scoreSchema, await jsonBody(c));
    limitNest(user.id);
    await submitScore(chatId, user.id, game, body.score);
    const progress = await buildProgress(chatId);
    return c.json({ progress: progress ? progress(user.id) : null });
  });

  api.post('/api/chats/:id/pigeon', async (c) => {
    const user = c.get('user');
    const chatId = intParam(c.req.param('id'), 'chat.not_found');
    const body = parseBody(pigeonSchema, await jsonBody(c));
    limitNest(user.id);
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
        await feedPigeon(chatId, user.id, c.get('v2'));
        break;
      case 'style':
        await stylePigeon(chatId, user.id, body.style ?? (body as Record<string, unknown>));
        break;
      case 'pet':
        await petPigeon(chatId, user.id);
        break;
      case 'scenery':
        if (body.scenery === undefined) throw badRequest('pigeon.scenery_invalid');
        await setScenery(chatId, user.id, body.scenery);
        break;
      case 'rename':
        if (body.name === undefined) throw badRequest('pigeon.name_invalid');
        await renamePigeon(chatId, user.id, body.name);
        break;
    }
    return c.json({ ok: true });
  });
}
