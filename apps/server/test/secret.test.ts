// Sealed letters: device binding, counters, acknowledgement and closing, against a real Postgres.
// Runs in its own schema, recreated every time: TEST_DATABASE_URL=postgres://... npx tsx --test test/secret.test.ts
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { Hono } from 'hono';
import pg from 'pg';
import type { AppEnv } from '../src/http';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to a throwaway database');
const SCHEMA = 'secret_test';
process.env.DATABASE_URL = `${url}?options=-c%20search_path%3D${SCHEMA}`;

const db = await import('../src/db');
const secret = await import('../src/secret');
const realtime = await import('../src/realtime');
const { registerSecretRoutes } = await import('../src/routes-secret');
const { ApiError } = await import('../src/errors');

const api = new Hono<AppEnv>();
api.use('*', async (c, next) => {
  const [user] = await db.query('SELECT * FROM users WHERE id = $1', [Number(c.req.header('x-user'))]);
  c.set('user', user as never);
  c.set('sessionId', c.req.header('x-session') ? Number(c.req.header('x-session')) : null);
  await next();
});
api.onError((err, c) => (err instanceof ApiError
  ? c.json({ error: { code: err.code } }, err.status as 400)
  : (console.error(err), c.json({ error: { code: 'common.server' } }, 500))));
registerSecretRoutes(api);

type Device = { user: number; name: string; session: number | null };
type Res = { status: number; body: any };
async function call(d: Device, method: string, route: string, body?: unknown): Promise<Res> {
  const res = await api.request(`/api/secret${route}`, {
    method,
    headers: { 'x-user': String(d.user), 'content-type': 'application/json', ...(d.session ? { 'x-session': String(d.session) } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
const fails = (res: Res, status: number, code: string) => assert.deepEqual([res.status, res.body.error?.code], [status, code]);
const bytes = (n: number) => crypto.randomBytes(n).toString('base64');
const letter = (counter: number, size = 60) => ({ counter, nonce: bytes(24), ciphertext: bytes(size) });

let counter = 0;
async function device(user?: Device): Promise<Device> {
  counter += 1;
  const name = user?.name ?? `user${counter}`;
  const id = user?.user ?? (await db.query<{ id: number }>("INSERT INTO users (username, password_hash) VALUES ($1, 'x') RETURNING id", [name]))[0].id;
  const [session] = await db.query<{ id: number }>(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '9 days') RETURNING id",
    [id, crypto.randomBytes(32).toString('hex')],
  );
  return { user: id, name, session: session.id };
}
async function friends(): Promise<[Device, Device]> {
  const a = await device();
  const b = await device();
  await db.exec("INSERT INTO chats (user_a_id, user_b_id, status, requested_by) VALUES ($1, $2, 'accepted', $1)", [a.user, b.user]);
  return [a, b];
}
async function open(): Promise<[number, Device, Device]> {
  const [a, b] = await friends();
  const req = await call(a, 'POST', '', { username: b.name, publicKey: bytes(32) });
  assert.equal(req.status, 200);
  assert.equal((await call(b, 'POST', `/${req.body.chat.chatId}/accept`, { publicKey: bytes(32) })).status, 200);
  return [req.body.chat.chatId, a, b];
}
function listen(d: Device): any[] {
  const events: any[] = [];
  realtime.addConnection({ readyState: 1, on: () => undefined, send: (raw: string) => events.push(JSON.parse(raw)) } as never, d.user, d.session, { v2: true });
  return events;
}

before(async () => {
  const raw = new pg.Client({ connectionString: url });
  await raw.connect();
  await raw.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
  await raw.end();
  await db.initDb();
});
after(() => db.pool.end());

test('request rules: contacts only, valid key, real session, one per device', async () => {
  const [a, b] = await friends();
  const stranger = await device();
  const ask = (d: Device, username: string, publicKey = bytes(32)) => call(d, 'POST', '', { username, publicKey });
  fails(await ask(stranger, b.name), 403, 'secret.contact_required');
  fails(await ask(a, 'nobody'), 404, 'secret.user_not_found');
  fails(await ask(a, a.name), 404, 'secret.user_not_found');
  for (const key of [bytes(31), bytes(33), '', '!'.repeat(43)]) fails(await ask(a, b.name, key), 400, 'secret.key_invalid');
  fails(await ask({ ...a, session: null }, b.name), 403, 'secret.session_required');
  const both = await Promise.all([ask(a, b.name), ask(a, b.name)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
});

test('accept binds one device; the requester and outsiders cannot accept', async () => {
  const [a, b] = await friends();
  const b2 = await device(b);
  const requesterKey = bytes(32);
  const { chatId } = (await call(a, 'POST', '', { username: b.name, publicKey: requesterKey })).body.chat;
  const accept = (d: Device, publicKey = bytes(32)) => call(d, 'POST', `/${chatId}/accept`, { publicKey });
  fails(await accept(a), 409, 'secret.accept_own');
  fails(await accept(await device()), 404, 'secret.not_found');
  fails(await accept(b, requesterKey), 400, 'secret.key_invalid');
  fails(await call(a, 'POST', `/${chatId}/envelopes`, letter(0)), 409, 'secret.not_accepted');
  const results = await Promise.all([accept(b), accept(b2)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const views = await Promise.all([b, b2].map((d) => call(d, 'GET', '')));
  assert.deepEqual(views.map((v) => v.body.chats[0].thisDevice).sort(), [false, true]);
  assert.equal(views[0].body.chats[0].requesterKey, requesterKey);
});

test('only the bound devices read, send or receive events', async () => {
  const [chat, a, b] = await open();
  const b2 = await device(b);
  const [onB, onB2] = [listen(b), listen(b2)];
  const sent = await call(a, 'POST', `/${chat}/envelopes`, letter(0));
  assert.equal(sent.status, 200);
  assert.deepEqual(onB.filter((e) => e.type === 'secret:envelope').map((e) => e.envelope.id), [sent.body.envelope.id]);
  assert.equal(onB2.filter((e) => e.type === 'secret:envelope').length, 0);
  for (const other of [b2, { ...b, session: null }]) {
    fails(await call(other, 'GET', `/${chat}/envelopes`), 403, 'secret.other_device');
    fails(await call(other, 'POST', `/${chat}/envelopes`, letter(0)), 403, 'secret.other_device');
    fails(await call(other, 'POST', `/${chat}/ack`, { upToId: 1e9 }), 403, 'secret.other_device');
  }
  fails(await call(await device(), 'GET', `/${chat}/envelopes`), 404, 'secret.not_found');
  assert.equal((await call(b, 'GET', `/${chat}/envelopes`)).body.envelopes.length, 1);
  assert.equal((await call(a, 'GET', `/${chat}/envelopes`)).body.envelopes.length, 0, 'own letters are not echoed');
});

test('envelope validation', async () => {
  const [chat, a] = await open();
  const send = (body: object) => call(a, 'POST', `/${chat}/envelopes`, { ...letter(0), ...body });
  fails(await send({ nonce: bytes(12) }), 400, 'secret.envelope_invalid');
  fails(await send({ ciphertext: bytes(16) }), 400, 'secret.envelope_invalid');
  fails(await send({ ciphertext: 'not base64!' }), 400, 'secret.envelope_invalid');
  fails(await send({ ciphertext: bytes(8193) }), 400, 'secret.too_long');
  fails(await send({ counter: -1 }), 400, 'validation.invalid');
  assert.equal((await send({ ciphertext: bytes(8192) })).status, 200);
});

test('counters: retries are harmless, reuse and replay are refused, even after delivery', async () => {
  const [chat, a, b] = await open();
  const send = (body: object) => call(a, 'POST', `/${chat}/envelopes`, body);
  const first = letter(0);
  const twice = await Promise.all([send(first), send(first)]);
  assert.deepEqual(twice.map((r) => r.status), [200, 200]);
  assert.equal(twice[0].body.envelope.id, twice[1].body.envelope.id);
  fails(await send(letter(0)), 409, 'secret.counter_used');
  assert.equal((await call(b, 'POST', `/${chat}/envelopes`, letter(0))).status, 200, 'each direction counts on its own');
  await call(b, 'POST', `/${chat}/ack`, { upToId: first && twice[0].body.envelope.id });
  fails(await send(first), 409, 'secret.counter_used');
  assert.equal((await send(letter(5))).status, 200);
  assert.equal((await send(letter(3))).status, 200, 'late but new is fine');
  await db.exec("INSERT INTO secret_envelopes (chat_id, sender_id, counter, nonce, ciphertext) VALUES ($1, $2, 900, 'n', 'c')", [chat, a.user]);
  fails(await send(letter(10)), 409, 'secret.counter_used');
});

test('a counter far above the last one is refused, before and after delivery', async () => {
  const [chat, a, b] = await open();
  const send = (counter: number) => call(a, 'POST', `/${chat}/envelopes`, letter(counter));
  fails(await send(500), 400, 'secret.envelope_invalid');
  assert.equal((await send(499)).status, 200);
  fails(await send(1000), 400, 'secret.envelope_invalid');
  const [{ id }] = (await call(b, 'GET', `/${chat}/envelopes`)).body.envelopes;
  await call(b, 'POST', `/${chat}/ack`, { upToId: id });
  fails(await send(1000), 400, 'secret.envelope_invalid');
  assert.equal((await send(999)).status, 200, 'the highest counter is remembered after delivery');
  fails(await call(b, 'POST', `/${chat}/envelopes`, letter(999)), 400, 'secret.envelope_invalid');
});

test('one contact can ask ten times a day, however often the chats are closed', async () => {
  const [a, b] = await friends();
  const ask = (from: Device, to: Device) => call(from, 'POST', '', { username: to.name, publicKey: bytes(32) });
  for (let i = 0; i < 10; i += 1) {
    const { chat } = (await ask(a, b)).body;
    await call(i % 2 ? a : b, 'DELETE', `/${chat.chatId}`);
  }
  fails(await ask(a, b), 409, 'secret.too_many');
  assert.equal((await ask(b, a)).status, 200, 'the other person has their own allowance');
  await db.exec("UPDATE chats SET created_at = NOW() - INTERVAL '25 hours' WHERE kind = 'secret' AND requested_by = $1", [a.user]);
  await call(a, 'DELETE', `/${(await call(a, 'GET', '')).body.chats[0].chatId}`);
  assert.equal((await ask(a, b)).status, 200);
});

test('closed chats never push open or pending ones out of the list', async () => {
  const [accepted, a, b] = await open();
  const other = await device(b); // a second device can ask while the first chat is open
  const pending = (await call(other, 'POST', '', { username: a.name, publicKey: bytes(32) })).body.chat.chatId;
  await db.exec(
    `WITH c AS (INSERT INTO chats (kind, user_a_id, user_b_id, status, requested_by, created_at)
       SELECT 'secret', $1::int, $2::int, 'pending', $2::int, NOW() + INTERVAL '1 minute' FROM generate_series(1, 150) RETURNING id)
     INSERT INTO secret_chats (chat_id, requester_key, closed_at) SELECT id, 'k', CASE WHEN id % 2 = 0 THEN NOW() END FROM c`,
    [a.user, b.user],
  ); // odd ones are closed because their device is gone
  const { chats } = (await call(a, 'GET', '')).body;
  assert.equal(chats.length, 102);
  assert.deepEqual(chats.slice(0, 2).map((c: any) => [c.chatId, c.status]), [[pending, 'pending'], [accepted, 'accepted']]);
  assert.ok(chats.slice(2).every((c: any) => c.status === 'closed'));
});

test('a burst larger than the connection pool gets through', async () => {
  const [chat, a, b] = await open();
  const results = await Promise.all(Array.from({ length: 25 }, (_, i) => call(a, 'POST', `/${chat}/envelopes`, letter(i))));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await call(b, 'GET', `/${chat}/envelopes`)).body.envelopes.length, 25);
});

test('acknowledged letters are destroyed, the others stay', async () => {
  const [chat, a, b] = await open();
  const ids: number[] = [];
  for (let i = 0; i < 3; i += 1) ids.push((await call(a, 'POST', `/${chat}/envelopes`, letter(i))).body.envelope.id);
  await call(b, 'POST', `/${chat}/envelopes`, letter(0));
  await call(b, 'POST', `/${chat}/ack`, { upToId: ids[1] });
  const left = (await call(b, 'GET', `/${chat}/envelopes`)).body.envelopes;
  assert.deepEqual(left.map((e: any) => e.id), [ids[2]]);
  assert.equal((await call(a, 'GET', `/${chat}/envelopes`)).body.envelopes.length, 1, 'my ack does not delete what I sent');
  const stored = await db.query<{ nonce: string; ciphertext: string }>('SELECT nonce, ciphertext FROM secret_envelopes WHERE id = ANY($1::bigint[])', [ids.slice(0, 2)]);
  assert.ok(stored.every((r) => r.nonce === '' && r.ciphertext === ''));
});

test('closing, logging out and blocking all end the chat', async () => {
  const [one, a, b] = await open();
  await call(a, 'POST', `/${one}/envelopes`, letter(0));
  fails(await call(await device(), 'DELETE', `/${one}`), 404, 'secret.not_found');
  assert.equal((await call(b, 'DELETE', `/${one}`)).status, 200);
  fails(await call(a, 'POST', `/${one}/envelopes`, letter(1)), 409, 'secret.closed');
  assert.equal((await db.query('SELECT 1 FROM secret_envelopes WHERE chat_id = $1', [one])).length, 0);

  const [two, c, d] = await open();
  await db.exec('DELETE FROM refresh_tokens WHERE id = $1', [d.session]);
  fails(await call(c, 'POST', `/${two}/envelopes`, letter(0)), 409, 'secret.closed');
  assert.equal((await call(c, 'GET', '')).body.chats[0].status, 'closed');

  const [three, e, f] = await open();
  const events = listen(e);
  await db.exec('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [f.user, e.user]);
  fails(await call(e, 'POST', `/${three}/envelopes`, letter(0)), 409, 'secret.closed');
  await secret.closeSecretChatsBetween(f.user, e.user);
  assert.equal(events.find((x) => x.type === 'secret:updated')?.chat.status, 'closed');
  await db.exec('DELETE FROM blocks');
  assert.equal((await call(e, 'GET', '')).body.chats[0].status, 'closed', 'unblocking does not reopen it');
});

test('letters expire after 30 days and old closed chats are forgotten', async () => {
  const [chat, a, b] = await open();
  await call(a, 'POST', `/${chat}/envelopes`, letter(0));
  await db.exec("UPDATE secret_envelopes SET created_at = NOW() - INTERVAL '31 days' WHERE chat_id = $1", [chat]);
  assert.equal((await call(b, 'GET', `/${chat}/envelopes`)).body.envelopes.length, 0);
  await secret.runSecretMaintenance();
  assert.equal((await db.query("SELECT 1 FROM secret_envelopes WHERE chat_id = $1 AND ciphertext <> ''", [chat])).length, 0);
  assert.equal((await call(a, 'GET', '')).body.chats[0].status, 'accepted');
  await db.exec("UPDATE secret_chats SET closed_at = NOW() - INTERVAL '31 days' WHERE chat_id = $1", [chat]);
  await secret.runSecretMaintenance();
  assert.equal((await call(a, 'GET', '')).body.chats.length, 0);
});
