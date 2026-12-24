// Pigeon progress, errands, postcards, games and maintenance against a real Postgres.
// Runs in its own schema, recreated every time: TEST_DATABASE_URL=postgres://... npx tsx --test test/nest.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { Hono } from 'hono';
import pg from 'pg';
import {
  addDays, ERRAND_TARGETS, romeDay, weekStart, XP_DAILY_CAPS, xpForLevel,
  type DiaryEntry, type NestPayload,
} from '@pigeon/shared';
import type { AppEnv } from '../src/http';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to a throwaway database');
const SCHEMA = 'nest_test';
process.env.DATABASE_URL = `${url}?options=-c%20search_path%3D${SCHEMA}`;
process.env.UPLOAD_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'nest-test-'));

const db = await import('../src/db');
const pigeons = await import('../src/pigeon-service');
const progress = await import('../src/progress');
const postcards = await import('../src/postcards');
const realtime = await import('../src/realtime');
const media = await import('../src/media');
const { registerNestRoutes } = await import('../src/routes-nest');
const { ApiError } = await import('../src/errors');

const api = new Hono<AppEnv>();
api.use('*', async (c, next) => {
  const [user] = await db.query('SELECT * FROM users WHERE id = $1', [Number(c.req.header('x-user'))]);
  c.set('user', user as never);
  c.set('sessionId', null);
  c.set('v2', c.req.header('x-old') === undefined);
  await next();
});
api.onError((err, c) => (err instanceof ApiError
  ? c.json({ error: { code: err.code } }, err.status as 400)
  : (console.error(err), c.json({ error: { code: 'common.server' } }, 500))));
registerNestRoutes(api);

type Res = { status: number; body: any };
async function call(user: number, method: string, route: string, body?: unknown): Promise<Res> {
  const res = await api.request(`/api${route}`, {
    method, headers: { 'x-user': String(user), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
const act = (user: number, chat: number, action: string, extra: object = {}) =>
  call(user, 'POST', `/chats/${chat}/pigeon`, { action, ...extra });
const nest = async (user: number, chat: number): Promise<NestPayload> => (await call(user, 'GET', `/chats/${chat}/nest`)).body;
const diary = async (user: number, chat: number): Promise<DiaryEntry[]> => (await call(user, 'GET', `/chats/${chat}/diary`)).body.entries;
const fails = (res: Res, status: number, code: string) => assert.deepEqual([res.status, res.body.error?.code], [status, code]);

let counter = 0;
async function newUser(): Promise<number> {
  counter += 1;
  const [row] = await db.query<{ id: number }>("INSERT INTO users (username, password_hash) VALUES ($1, 'x') RETURNING id", [`user${counter}`]);
  return row.id;
}
async function newChat(): Promise<[number, number, number]> {
  const a = await newUser();
  const b = await newUser();
  const [chat] = await db.query<{ id: number }>("INSERT INTO chats (user_a_id, user_b_id, status, requested_by) VALUES ($1, $2, 'accepted', $1) RETURNING id", [a, b]);
  return [chat.id, a, b];
}
async function newGroup(size: number): Promise<[number, number[]]> {
  const users: number[] = [];
  for (let i = 0; i < size; i += 1) users.push(await newUser());
  const [chat] = await db.query<{ id: number }>("INSERT INTO chats (kind, title, status, requested_by) VALUES ('group', 'Tetto', 'accepted', $1) RETURNING id", [users[0]]);
  for (const id of users) await db.exec('INSERT INTO chat_members (chat_id, user_id) VALUES ($1, $2)', [chat.id, id]);
  return [chat.id, users];
}
async function adopt(chat: number, a: number, b: number): Promise<void> {
  assert.equal((await act(a, chat, 'request')).status, 200);
  assert.equal((await act(b, chat, 'accept')).status, 200);
}
async function pigeonChat(): Promise<[number, number, number]> {
  const [chat, a, b] = await newChat();
  await adopt(chat, a, b);
  // An errand nobody completes by accident, so XP numbers below are exact.
  await setErrand(chat, 'send_voice');
  return [chat, a, b];
}
async function setErrand(chat: number, kind: keyof typeof ERRAND_TARGETS): Promise<void> {
  await db.exec(
    `INSERT INTO pigeon_errands (chat_id, day, kind, target) VALUES ($1, $2, $3, $4)
     ON CONFLICT (chat_id, day) DO UPDATE SET kind = $3, target = $4, progress = 0, completed_at = NULL`,
    [chat, romeDay(), kind, ERRAND_TARGETS[kind]],
  );
}
const xpOf = async (chat: number) => (await db.query<{ xp: number }>('SELECT xp FROM pigeons WHERE chat_id = $1', [chat]))[0].xp;
const setXp = (chat: number, xp: number) => db.exec('UPDATE pigeons SET xp = $2 WHERE chat_id = $1', [chat, xp]);
async function say(chat: number, user: number, kind: Parameters<typeof progress.onUserMessage>[2] = 'text'): Promise<number> {
  const [m] = await db.query<{ id: number }>("INSERT INTO messages (chat_id, user_id, content) VALUES ($1, $2, 'ciao') RETURNING id", [chat, user]);
  await progress.onUserMessage(chat, user, kind);
  return m.id;
}
async function sendCard(chat: number, user: number, flightSeconds = 600): Promise<number> {
  return db.tx(async (client) => {
    const { rows } = await client.query("INSERT INTO messages (chat_id, user_id, content) VALUES ($1, $2, 'segreto') RETURNING id", [chat, user]);
    await postcards.insertPostcard(client, rows[0].id, { design: 'sea', flightSeconds });
    return rows[0].id as number;
  });
}
const arrive = (id: number) => db.exec(
  "UPDATE postcards SET arrives_at = NOW() - INTERVAL '1 second', departs_at = NOW() - INTERVAL '1 second' - (arrives_at - departs_at) WHERE message_id = $1", [id]);
const count = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${sql}`, params))[0].n;

function listen(user: number, v2 = true): any[] {
  const events: any[] = [];
  realtime.addConnection({ readyState: 1, on: () => undefined, send: (raw: string) => events.push(JSON.parse(raw)) } as never, user, null, { v2 });
  return events;
}

before(async () => {
  const raw = new pg.Client({ connectionString: url });
  await raw.connect();
  await raw.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
  await raw.end();
  await db.initDb();
});
beforeEach(() => db.exec('DELETE FROM pigeon_requests'));
after(async () => {
  await db.pool.end();
  await fs.rm(process.env.UPLOAD_DIR as string, { recursive: true, force: true });
});

test('chat XP needs both sides', async () => {
  const [chat, a, b] = await pigeonChat();
  for (let i = 0; i < 8; i += 1) await say(chat, a);
  assert.equal(await xpOf(chat), 0);
  await say(chat, b);
  await say(chat, b);
  assert.equal(await xpOf(chat), 2);
  for (let i = 0; i < 30; i += 1) { await say(chat, a); await say(chat, b); }
  assert.equal(await xpOf(chat), XP_DAILY_CAPS.chat);
});

test('daily caps hold when awards arrive at the same time', async () => {
  const [chat] = await pigeonChat();
  await Promise.all(Array.from({ length: 25 }, () => progress.awardXp(chat, 'postcard', 7)));
  assert.equal(await xpOf(chat), XP_DAILY_CAPS.postcard);
  await progress.awardXp(chat, 'postcard', 7, Date.now() + 86400_000);
  assert.equal(await xpOf(chat), XP_DAILY_CAPS.postcard + 7, 'a new day starts from zero');
});

test('parallel feeds do not deadlock, lose hunger or farm XP', async () => {
  const [chat, a, b] = await pigeonChat();
  await db.exec('UPDATE pigeons SET hunger = 100, hunger_updated_at = NOW() WHERE chat_id = $1', [chat]);
  const results = await Promise.all(Array.from({ length: 24 }, (_, i) => act(i % 2 ? a : b, chat, 'feed')));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(await xpOf(chat), 30);
  const [row] = await db.query<{ hunger: number }>('SELECT hunger FROM pigeons WHERE chat_id = $1', [chat]);
  assert.equal(row.hunger, 0);
});

test('only one of several simultaneous pets counts', async () => {
  const [chat, a, b] = await pigeonChat();
  const events = listen(b);
  assert.equal((await nest(a, chat)).progress?.canPet, true);
  const results = await Promise.all([act(a, chat, 'pet'), act(b, chat, 'pet'), act(a, chat, 'pet')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(await xpOf(chat), 5);
  assert.equal((await nest(a, chat)).progress?.canPet, false);
  assert.equal(events.filter((e) => e.type === 'pigeon:petted').length, 1);
  assert.equal(events.filter((e) => e.type === 'pigeon:progress').length, 1);
});

test('a level-up is announced once, with its unlocks in the diary', async () => {
  const [chat, a, b] = await pigeonChat();
  const v2 = listen(a);
  const v1 = listen(b, false);
  await setXp(chat, xpForLevel(5) - 1);
  await Promise.all([progress.awardXp(chat, 'game', 5), progress.awardXp(chat, 'pet', 5)]);
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'system'", [chat]), 1);
  const entry = (await diary(a, chat)).find((e) => e.kind === 'level_up');
  assert.deepEqual([entry?.data.level, entry?.data.accessories], [5, ['chef_hat']]);
  assert.equal(v2.filter((e) => e.type === 'pigeon:progress' && e.leveledUp).length, 1);
  assert.equal(v2.find((e) => e.type === 'message:new' && e.message.system)?.message.system.level, 5);
  assert.match(v1.find((e) => e.type === 'message:new')?.message.content, /5/);
});

test('locked looks and sceneries are refused, but what a pigeon already wore stays', async () => {
  const [chat, a] = await pigeonChat();
  await db.exec("UPDATE pigeons SET color = 'rosa', food = 'semi', accessories = 'crown,skates' WHERE chat_id = $1", [chat]);
  assert.equal((await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: [] } })).status, 200);
  assert.equal((await act(a, chat, 'style', { style: { color: 'rosa', food: 'semi', accessories: ['crown', 'skates'] } })).status, 200);
  assert.ok((await nest(a, chat)).progress?.kept.includes('crown'));
  fails(await act(a, chat, 'style', { style: { color: 'lilla', food: 'semi' } }), 403, 'pigeon.locked');
  fails(await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: ['wizard_hat'] } }), 403, 'pigeon.locked');
  fails(await act(a, chat, 'scenery', { scenery: 'space' }), 403, 'pigeon.locked');
  fails(await act(a, chat, 'scenery', { scenery: 'constructor' }), 400, 'pigeon.scenery_invalid');
  await setXp(chat, xpForLevel(17));
  assert.equal((await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: ['wizard_hat'] } })).status, 200);
  assert.equal((await act(a, chat, 'scenery', { scenery: 'snow' })).status, 200);
  const state = await nest(a, chat);
  assert.deepEqual([state.pigeon?.style.accessories, state.progress?.scenery], [['wizard_hat'], 'snow']);
});

test('rename cleans the name and tells the registry', async () => {
  const [chat, a] = await pigeonChat();
  assert.equal((await act(a, chat, 'rename', { name: '  Sir \u202e Coo  ' })).status, 200);
  assert.equal((await nest(a, chat)).pigeon?.name, 'Sir Coo');
  assert.equal(await count("pigeon_registry WHERE chat_id = $1 AND name = 'Sir Coo'", [chat]), 1);
  fails(await act(a, chat, 'rename', { name: ' \u200b ' }), 400, 'pigeon.name_invalid');
  fails(await act(a, chat, 'rename', { name: 'x'.repeat(25) }), 400, 'pigeon.name_invalid');
});

test('groups: any other member adopts, exactly once', async () => {
  const [chat, [a, b, c]] = await newGroup(3);
  await act(a, chat, 'request');
  fails(await act(a, chat, 'accept'), 409, 'pigeon.conflict_own_request_accept');
  const results = await Promise.all([act(b, chat, 'accept'), act(c, chat, 'accept')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await count("messages WHERE chat_id = $1 AND system_event->>'kind' = 'pigeon_adopted'", [chat]), 1);
  assert.deepEqual((await diary(c, chat)).map((e) => e.kind), ['adopted']);
});

test('a group pigeon outlives the account that adopted it', async () => {
  const [chat, [a, b]] = await newGroup(3);
  await adopt(chat, a, b);
  await db.exec('DELETE FROM users WHERE id = $1', [a]);
  await db.exec("UPDATE messages SET created_at = NOW() - INTERVAL '2 hours' WHERE chat_id = $1", [chat]);
  await db.exec("UPDATE pigeons SET hunger = 90, last_spoke_at = NOW() - INTERVAL '3 hours' WHERE chat_id = $1", [chat]);
  const before = await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]);
  await pigeons.runPigeonSpeakTick();
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]), before + 1, 'speak tick');
  assert.equal((await act(b, chat, 'feed')).status, 200);
  assert.equal((await nest(b, chat)).pigeon?.hunger, 50);
});

test('a swap keeps XP, souvenirs and diary, and earned accessories stay home', async () => {
  const [chat, a, b] = await pigeonChat();
  await setXp(chat, xpForLevel(10));
  await db.exec("UPDATE pigeons SET color = 'nero', food = 'semi' WHERE chat_id = $1", [chat]);
  assert.equal((await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: ['medal', 'beanie'] } })).status, 200);
  await db.exec("INSERT INTO pigeon_souvenirs (chat_id, kind) VALUES ($1, 'key')", [chat]);
  const old = (await db.query<{ registry_id: number }>('SELECT registry_id FROM pigeons WHERE chat_id = $1', [chat]))[0].registry_id;
  await adopt(chat, b, a);
  const state = await nest(a, chat);
  assert.equal(state.progress?.level, 10);
  assert.deepEqual(state.progress?.souvenirs, [{ kind: 'key', count: 1 }]);
  assert.deepEqual((await diary(a, chat)).map((e) => e.kind), ['swapped', 'adopted']);
  const [returned] = await db.query<{ accessories: string }>('SELECT accessories FROM dovecote WHERE registry_id = $1', [old]);
  assert.equal(returned.accessories, 'beanie');
});

test('outsiders, former members and blocked people cannot touch the nest', async () => {
  const [chat, a, b] = await pigeonChat();
  const stranger = await newUser();
  for (const res of [
    await call(stranger, 'GET', `/chats/${chat}/nest`), await call(stranger, 'GET', `/chats/${chat}/diary`),
    await act(stranger, chat, 'pet'), await call(stranger, 'POST', `/chats/${chat}/games/race/score`, { score: 1 }),
  ]) fails(res, 404, 'chat.not_found');
  const [group, [g1, g2, g3]] = await newGroup(3);
  await adopt(group, g1, g2);
  await db.exec('UPDATE chat_members SET left_at = NOW() WHERE chat_id = $1 AND user_id = $2', [group, g3]);
  fails(await act(g3, group, 'feed'), 404, 'chat.not_found');
  await db.exec('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [a, b]);
  fails(await act(b, chat, 'feed'), 409, 'chat.blocked');
  assert.equal((await nest(a, chat)).progress?.errand, null);
});

test('errand: both people must write, and it pays once', async () => {
  const [chat, a, b] = await pigeonChat();
  await setErrand(chat, 'both_write');
  await say(chat, a);
  await say(chat, a);
  assert.deepEqual((await nest(a, chat)).progress?.errand, { kind: 'both_write', target: 2, progress: 1, completed: false });
  await say(chat, b);
  await say(chat, a);
  assert.equal((await nest(a, chat)).progress?.errand?.completed, true);
  assert.equal(await xpOf(chat), 25 + 4);
  assert.equal((await diary(a, chat))[0].kind, 'errands');
});

test('errand changes when the chat can no longer do it', async () => {
  const [chat, [a, b]] = await newGroup(2);
  await adopt(chat, a, b);
  await setErrand(chat, 'both_write');
  await db.exec('UPDATE chat_members SET left_at = NOW() WHERE chat_id = $1 AND user_id = $2', [chat, b]);
  const first = (await nest(a, chat)).progress?.errand;
  assert.notEqual(first?.kind, 'both_write');
  assert.deepEqual((await nest(a, chat)).progress?.errand, first);
});

test('postcards: validation, one in flight per pigeon, pigeon required', async () => {
  for (const bad of [null, {}, { design: 'sea', flightSeconds: 5 }, { design: 'nope', flightSeconds: 600 }]) {
    assert.throws(() => postcards.parsePostcard(bad), { code: 'postcard.invalid' });
  }
  assert.deepEqual(postcards.parsePostcard({ design: 'sea', flightSeconds: 600 }), { design: 'sea', flightSeconds: 600 });
  const [chat, a, b] = await pigeonChat();
  const results = await Promise.allSettled([sendCard(chat, a), sendCard(chat, a)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code, 'postcard.already_flying');
  await assert.rejects(sendCard(chat, b), { code: 'postcard.already_flying' });
  const [empty, c] = await newChat();
  await assert.rejects(sendCard(empty, c), { code: 'postcard.no_pigeon' });
  assert.equal(await count('messages WHERE chat_id = $1', [empty]), 0, 'the message is rolled back too');
});

test('two ticks land a postcard once', async () => {
  const [chat, a, b] = await pigeonChat();
  const toB = listen(b);
  const [other, c] = await pigeonChat();
  const early = await sendCard(other, c);
  const id = await sendCard(chat, a, 86400);
  await arrive(id);
  await Promise.all([postcards.runPostcardTick(), postcards.runPostcardTick(), postcards.runPostcardTick()]);
  assert.equal(await count('pigeon_souvenirs WHERE chat_id = $1', [chat]), 1);
  assert.equal(await count("pigeon_diary WHERE chat_id = $1 AND kind = 'postcard'", [chat]), 1);
  assert.equal(await count('postcards WHERE message_id = $1 AND landed_at IS NULL', [early]), 1);
  assert.equal(await xpOf(chat), 30);
  const landed = toB.filter((e) => e.type === 'postcard:landed');
  assert.equal(landed.length, 1);
  assert.equal(landed[0].message.content, 'segreto');
  assert.equal(landed[0].message.postcard.landed, true);
  assert.equal(await count('postcards pc JOIN messages m ON m.id = pc.message_id WHERE m.chat_id = $1 AND pc.landed_at IS NULL', [chat]), 0);
  await sendCard(chat, b);
});

test('a deleted card never lands; a disappearing one outlives its flight', async () => {
  const [chat, a, b] = await pigeonChat();
  const gone = await sendCard(chat, a);
  await db.exec('UPDATE messages SET deleted_at = NOW() WHERE id = $1', [gone]);
  await arrive(gone);
  await postcards.runPostcardTick();
  assert.equal(await count('pigeon_souvenirs WHERE chat_id = $1', [chat]), 0);
  const id = await db.tx(async (client) => {
    const { rows } = await client.query("INSERT INTO messages (chat_id, user_id, content, expires_at) VALUES ($1, $2, 'x', NOW() + INTERVAL '5 minutes') RETURNING id", [chat, b]);
    await postcards.insertPostcard(client, rows[0].id, { design: 'night', flightSeconds: 3600 });
    return rows[0].id;
  });
  assert.equal(await count('postcards pc JOIN messages m ON m.id = pc.message_id WHERE m.id = $1 AND m.expires_at > pc.arrives_at', [id]), 1);
});

test('while the pigeon is out the nest is empty for everybody', async () => {
  const [chat, a, b] = await pigeonChat();
  const toB = listen(b);
  assert.equal((await nest(b, chat)).progress?.awayUntil, null);
  const coos = await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]);
  const id = await sendCard(chat, a, 3600);
  const seen = (await nest(b, chat)).progress;
  const [card] = await db.query<{ arrives_at: Date }>('SELECT arrives_at FROM postcards WHERE message_id = $1', [id]);
  assert.equal(seen?.awayUntil, card.arrives_at.toISOString());
  assert.equal(JSON.stringify(await nest(b, chat)).includes('segreto'), false);
  assert.equal((await nest(a, chat)).progress?.awayUntil, seen?.awayUntil);

  await db.exec('UPDATE pigeons SET hunger = 80, hunger_updated_at = NOW(), last_spoke_at = NULL WHERE chat_id = $1', [chat]);
  for (const user of [a, b]) {
    fails(await act(user, chat, 'feed'), 409, 'pigeon.away');
    fails(await act(user, chat, 'pet'), 409, 'pigeon.away');
  }
  const old = await api.request(`/api/chats/${chat}/pigeon`, {
    method: 'POST', headers: { 'x-user': String(b), 'x-old': '1', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'feed' }),
  });
  assert.equal(old.status, 200, 'the first app cannot know that it is away');
  assert.ok((await nest(a, chat)).pigeon!.hunger < 80);
  await pigeons.runPigeonSpeakTick(Date.now() + 86400_000);
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]), coos, 'no coo from an empty nest');

  // Even with no points left for today, everybody hears that it is back.
  await db.exec("INSERT INTO pigeon_xp_days (chat_id, day, source, amount) VALUES ($1, $2, 'postcard', $3)", [chat, romeDay(), XP_DAILY_CAPS.postcard]);
  toB.length = 0;
  await arrive(id);
  await postcards.runPostcardTick();
  const back = toB.filter((e) => e.type === 'pigeon:progress').at(-1);
  assert.ok(back);
  assert.equal(back.progress.awayUntil, null);
  assert.equal((await act(b, chat, 'pet')).status, 200);
});

test('a swap waits for a pigeon that is out, and the reserved one can still be released', async () => {
  const [chat, a, b] = await pigeonChat();
  const id = await sendCard(chat, a);
  assert.equal((await act(b, chat, 'request')).status, 200);
  const before = (await nest(a, chat)).pigeon?.name;
  fails(await act(a, chat, 'accept'), 409, 'pigeon.away');
  const old = await api.request(`/api/chats/${chat}/pigeon`, {
    method: 'POST', headers: { 'x-user': String(a), 'x-old': '1', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'accept' }),
  });
  assert.equal(old.status, 409);
  assert.equal((await nest(a, chat)).pigeon?.name, before);
  assert.equal(await pigeons.releasePendingPigeon(chat), true, 'blocking still frees the reserved one');
  assert.equal((await act(b, chat, 'request')).status, 200);
  await arrive(id);
  await postcards.runPostcardTick();
  assert.equal((await act(a, chat, 'accept')).status, 200);
});

test('what a pigeon wore leaves with it', async () => {
  const [chat, a, b] = await pigeonChat();
  await db.exec("UPDATE pigeons SET color = 'nero', food = 'semi', accessories = 'crown' WHERE chat_id = $1", [chat]);
  assert.equal((await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: [] } })).status, 200);
  assert.ok((await nest(a, chat)).progress?.kept.includes('crown'));
  await adopt(chat, b, a);
  assert.equal((await nest(a, chat)).progress?.kept.includes('crown'), false);
  fails(await act(a, chat, 'style', { style: { color: 'nero', food: 'semi', accessories: ['crown'] } }), 403, 'pigeon.locked');
});

test('snow chosen at Christmas melts below its level and is back next December', async () => {
  const [chat, a] = await pigeonChat();
  await db.exec("UPDATE pigeons SET scenery = 'snow' WHERE chat_id = $1", [chat]);
  const on = async (day: string) => (await progress.buildProgress(chat, Date.parse(`${day}T12:00:00Z`)))?.(a).scenery;
  assert.deepEqual([await on('2027-01-06'), await on('2027-01-07'), await on('2027-12-01')], ['snow', 'rooftop', 'snow']);
  await setXp(chat, xpForLevel(16));
  assert.equal(await on('2027-02-10'), 'snow');
});

test('losing the database connection inside a transaction only fails that transaction', async () => {
  const pid = async (client: pg.PoolClient) => (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  await assert.rejects(db.tx((client) => client.query('SELECT pg_terminate_backend(pg_backend_pid())')));
  await assert.rejects(db.tx(async (client) => {
    await db.exec('SELECT pg_terminate_backend($1)', [await pid(client)]);
    await new Promise((resolve) => setTimeout(resolve, 200)); // lost while no query is running
    await client.query('SELECT 1');
  }));
  assert.deepEqual(await db.query('SELECT 1 AS ok'), [{ ok: 1 }]);
});

test('games: limits, pace and weekly board', async () => {
  const [chat, a, b] = await pigeonChat();
  const play = (user: number, game: string, score: unknown) => call(user, 'POST', `/chats/${chat}/games/${game}/score`, { score });
  for (const bad of [-1, 401, 1.5]) fails(await play(a, 'crumbs', bad), 400, 'game.score_invalid');
  fails(await play(a, 'crumbs', 'x'), 400, 'validation.invalid');
  fails(await play(a, 'poker', 1), 404, 'game.not_found');
  const burst = await Promise.all([play(a, 'crumbs', 100), play(a, 'crumbs', 100), play(a, 'crumbs', 100)]);
  assert.deepEqual(burst.map((r) => r.status).sort(), [200, 429, 429]);
  await play(b, 'crumbs', 300);
  const lastWeek = `${addDays(weekStart(romeDay()), -1)}T12:00:00Z`;
  await db.exec("INSERT INTO game_scores (chat_id, user_id, game, score, created_at) VALUES ($1, $2, 'crumbs', 400, $3)", [chat, a, lastWeek]);
  const board = (await nest(a, chat)).progress?.leaderboard.crumbs;
  assert.deepEqual(board?.map((e) => [e.user.id, e.score]), [[b, 300], [a, 100]]);
});

test('weekly recap is written once, from numbers only', async () => {
  const [chat, a] = await pigeonChat();
  const monday = addDays(weekStart(romeDay()), 7);
  const at = Date.parse(`${monday}T10:00:00Z`);
  await say(chat, a);
  await Promise.all([progress.runDiaryTick(at), progress.runDiaryTick(at)]);
  const recaps = (await diary(a, chat)).filter((e) => e.kind === 'weekly_recap');
  assert.equal(recaps.length, 1);
  assert.equal(recaps[0].data.messages, 1);
  assert.equal(recaps[0].data.weekStart, addDays(monday, -7));
  assert.ok(!JSON.stringify(recaps[0].data).includes('ciao'));
});

test('context reactions respect the clock and the caps', async () => {
  const noon = Date.parse('2026-12-22T11:00:00Z');
  assert.equal(progress.contextFor(noon - 4 * 86400_000, noon, 0.99), 'long_silence');
  assert.equal(progress.contextFor(noon - 60_000, noon, 0), null);
  assert.equal(progress.contextFor(noon - 86400_000, noon, 0), 'first_today');
  assert.equal(progress.contextFor(noon - 86400_000, noon, 0.9), null);
  const [chat, a, b] = await pigeonChat();
  await db.exec("UPDATE pigeons SET last_spoke_at = NOW() - INTERVAL '1 hour' WHERE chat_id = $1", [chat]);
  await db.exec("INSERT INTO messages (chat_id, author_kind, content) VALUES ($1, 'pigeon', 'coo'), ($1, 'pigeon', 'coo')", [chat]);
  await db.exec("INSERT INTO messages (chat_id, user_id, content, created_at) VALUES ($1, $2, 'x', NOW() - INTERVAL '9 days')", [chat, a]);
  const before = await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]);
  await say(chat, b);
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]), before);
});

test('onUserMessage never throws', async () => {
  await progress.onUserMessage(999_999, 1, 'text');
  await progress.onUserMessage(Number.NaN, 1, 'text');
});

test('maintenance keeps every human message and every referenced file', async () => {
  const [chat, a] = await newChat();
  await db.exec("INSERT INTO messages (chat_id, user_id, content) SELECT $1, $2, 'm' || n FROM generate_series(1, 2300) n", [chat, a]);
  await db.exec("INSERT INTO messages (chat_id, user_id, content, created_at) VALUES ($1, NULL, 'da un account eliminato', NOW() - INTERVAL '90 days')", [chat]);
  await db.exec("INSERT INTO messages (chat_id, author_kind, content, created_at) VALUES ($1, 'pigeon', 'coo', NOW() - INTERVAL '90 days')", [chat]);
  const upload = async () => {
    const key = media.newStorageKey();
    const thumb = media.newStorageKey();
    const file = (k: string) => path.join(process.env.UPLOAD_DIR as string, k);
    await Promise.all([key, thumb].map((k) => fs.writeFile(file(k), 'x')));
    const [row] = await db.query<{ id: number }>(
      `INSERT INTO media (user_id, kind, mime, size_bytes, storage_key, thumb_key, created_at)
       VALUES ($1, 'image', 'image/jpeg', 1, $2, $3, NOW() - INTERVAL '3 days') RETURNING id`, [a, key, thumb]);
    const exists = async (k: string) => fs.access(file(k)).then(() => true, () => false);
    return { id: row.id, alive: async () => [await exists(key), await exists(thumb)] };
  };
  const [avatar, group, attached, orphan] = [await upload(), await upload(), await upload(), await upload()];
  await db.exec('UPDATE users SET avatar_media_id = $2 WHERE id = $1', [a, avatar.id]);
  await db.exec('UPDATE chats SET avatar_media_id = $2 WHERE id = $1', [chat, group.id]);
  await db.exec('INSERT INTO messages (chat_id, user_id, media_id) VALUES ($1, $2, $3)', [chat, a, attached.id]);
  await pigeons.runMaintenance();
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'user'", [chat]), 2302);
  assert.equal(await count("messages WHERE chat_id = $1 AND author_kind = 'pigeon'", [chat]), 0);
  for (const kept of [avatar, group, attached]) assert.deepEqual(await kept.alive(), [true, true]);
  assert.deepEqual(await orphan.alive(), [false, false]);
});
