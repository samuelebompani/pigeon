/// <reference types="node" />
// Two devices against the real secret routes and a real Postgres, in a schema that is recreated every time:
//   TEST_DATABASE_URL=postgres://... node --import tsx --test src/secret/integration.test.ts   (from apps/mobile)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { SecretChats } from './manager';
import type { SecretTransport } from './platform';
import { Disk, platformOn, Refused } from './testing';

const url = process.env.TEST_DATABASE_URL;
const SCHEMA = 'secret_client';
const skip = url ? false : 'set TEST_DATABASE_URL to a throwaway database';
const SERVER = '../../../server/src';
// The server is another project with its own settings, so its types stay out of this one.
const load = (path: string) => import(path) as Promise<any>;

let db: any, realtime: any, secret: any, app: any;
type Device = { user: number; name: string; session: number };

before(async () => {
  if (!url) return;
  process.env.DATABASE_URL = `${url}?options=-c%20search_path%3D${SCHEMA}`;
  const { default: pg } = await load('pg');
  const raw = new pg.Client({ connectionString: url });
  await raw.connect();
  await raw.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
  await raw.end();
  db = await load(`${SERVER}/db`);
  secret = await load(`${SERVER}/secret`);
  realtime = await load(`${SERVER}/realtime`);
  const { ApiError } = await load(`${SERVER}/errors`);
  const { registerSecretRoutes } = await load(`${SERVER}/routes-secret`);
  const { Hono } = await load('hono');
  await db.initDb();
  app = new Hono();
  app.use('*', async (c: any, next: any) => {
    const [user] = await db.query('SELECT * FROM users WHERE id = $1', [Number(c.req.header('x-user'))]);
    c.set('user', user);
    c.set('sessionId', Number(c.req.header('x-session')));
    await next();
  });
  app.onError((err: any, c: any) => (err instanceof ApiError
    ? c.json({ error: { code: err.code } }, err.status) : (console.error(err), c.json({ error: { code: 'common.server' } }, 500))));
  registerSecretRoutes(app);
});
after(() => db?.pool.end());

let count = 0;
async function device(owner?: Device): Promise<Device> {
  count += 1;
  const name = owner?.name ?? `client${count}`;
  const user = owner?.user ?? (await db.query("INSERT INTO users (username, password_hash) VALUES ($1, 'x') RETURNING id", [name]))[0].id;
  const [{ id }] = await db.query(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '9 days') RETURNING id",
    [user, crypto.randomBytes(32).toString('hex')],
  );
  return { user, name, session: id };
}

/** The same calls as data/actions.ts, with an answer that can get lost. */
function transport(d: Device, line: { loseNext?: string } = {}): SecretTransport {
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await app.request(`/api/secret${path}`, {
      method, headers: { 'x-user': String(d.user), 'x-session': String(d.session), 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    if (line.loseNext && `${method} ${path}`.endsWith(line.loseNext)) {
      line.loseNext = undefined;
      throw new Refused('common.network', 0);
    }
    if (res.status !== 200) throw new Refused(data.error.code, res.status);
    return data;
  };
  return {
    list: () => call('GET', ''),
    request: (username, publicKey) => call('POST', '', { username, publicKey }),
    accept: (id, publicKey) => call('POST', `/${id}/accept`, { publicKey }),
    close: (id) => call('DELETE', `/${id}`),
    envelopes: (id, from = 0) => call('GET', `/${id}/envelopes?after=${from}`),
    send: (id, envelope) => call('POST', `/${id}/envelopes`, envelope),
    ack: (id, upToId) => call('POST', `/${id}/ack`, { upToId }),
  };
}
function connect(d: Device, chats: SecretChats): void {
  realtime.addConnection({ readyState: 1, on: () => undefined, send: (raw: string) => chats.handleEvent(JSON.parse(raw)) }, d.user, d.session, { v2: true });
}
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`never happened: ${what}`);
}
async function friends() {
  const [da, dbb] = [await device(), await device()];
  await db.exec("INSERT INTO chats (user_a_id, user_b_id, status, requested_by) VALUES ($1, $2, 'accepted', $1)", [da.user, dbb.user]);
  return [da, dbb] as const;
}

test('two devices live: request, accept, letters over the socket, restart, close', { skip }, async () => {
  const [da, dbb] = await friends();
  const [diskA, diskB] = [new Disk(), new Disk()];
  const line: { loseNext?: string } = {};
  const a = new SecretChats(platformOn(diskA), transport(da, line), da.user);
  const b = new SecretChats(platformOn(diskB), transport(dbb), dbb.user);
  connect(da, a);
  connect(dbb, b);
  await a.start();
  await b.start();

  const { chatId } = await a.request(dbb.name);
  await until(() => b.getChat(chatId)?.status === 'incoming', 'the request arrives');
  await b.accept(chatId);
  await until(() => a.getChat(chatId)?.status === 'open', 'the acceptance arrives');
  assert.equal(a.getChat(chatId)!.safetyNumber, b.getChat(chatId)!.safetyNumber);

  await a.openChat(chatId);
  await b.openChat(chatId);
  await a.send(chatId, 'Sotto il ponte alle 6 🕊️');
  await until(() => b.getMessages(chatId).length === 1, 'the letter arrives');
  await b.send(chatId, 'Porto le briciole');
  await until(() => a.getMessages(chatId).length === 2, 'the answer arrives');
  await a.send(chatId, 'x'.repeat(1000));
  await a.send(chatId, '🕊'.repeat(1000));
  await until(() => b.getMessages(chatId).length === 4, 'the longest letters fit');
  await until(() => a.getMessages(chatId).every((m) => m.state !== 'sending'), 'all sent');

  // The answer to a post is lost, the letter is acknowledged, and the retry gets 409.
  line.loseNext = '/envelopes';
  await a.send(chatId, 'perso?');
  await until(() => b.getMessages(chatId).length === 5, 'delivered anyway');
  await b.catchUp(chatId);
  await a.flush(chatId);
  assert.equal(a.getMessages(chatId).at(-1)!.state, 'sent');

  const stored = await db.query('SELECT nonce, ciphertext FROM secret_envelopes WHERE chat_id = $1', [chatId]);
  assert.ok(stored.length >= 5 && stored.every((r: any) => r.ciphertext === ''), 'the server destroyed what was delivered');

  // Offline for a while, then a new process on the same disk.
  b.stop();
  await a.send(chatId, 'mentre dormivi');
  await a.flush(chatId);
  const b2 = new SecretChats(platformOn(diskB), transport(dbb), dbb.user);
  await b2.start();
  assert.deepEqual((await b2.openChat(chatId)).map((m) => m.text).slice(-2), ['perso?', 'mentre dormivi']);
  assert.equal(b2.getChat(chatId)!.missing, 0);

  // Another device of the same person sees the chat and cannot use it.
  const tablet = new SecretChats(platformOn(new Disk()), transport(await device(dbb)), dbb.user);
  await tablet.start();
  assert.equal(tablet.getChat(chatId)!.status, 'elsewhere');

  await b2.close(chatId);
  await until(() => a.getChat(chatId)?.status === 'closed', 'the other side hears about it');
  await a.sync();
  assert.deepEqual([diskA.vault.size, diskA.records.size, diskB.vault.size, diskB.records.size], [0, 0, 0, 0]);
  a.stop();
});

test('lost answers to request and accept, and logout of one side', { skip }, async () => {
  const [da, dbb] = await friends();
  const [lineA, lineB] = [{ loseNext: 'POST ' }, { loseNext: '/accept' }];
  const [diskA, diskB] = [new Disk(), new Disk()];
  const a = new SecretChats(platformOn(diskA), transport(da, lineA), da.user);
  const b = new SecretChats(platformOn(diskB), transport(dbb, lineB), dbb.user);
  await assert.rejects(a.request(dbb.name), { code: 'common.network' });
  await a.sync();
  const [{ chatId, status }] = a.getChats();
  assert.equal(status, 'outgoing', 'the draft was found again');
  await b.sync();
  await assert.rejects(b.accept(chatId), { code: 'common.network' });
  assert.equal((await b.accept(chatId)).status, 'open');
  await a.sync();
  await a.send(chatId, 'ciao');
  await a.flush(chatId);
  await b.catchUp(chatId);
  assert.equal(b.getChat(chatId)!.last!.text, 'ciao');

  // Letters that expired unread: the chat goes on and says that some are missing.
  await a.send(chatId, 'scaduta');
  await a.flush(chatId);
  await db.exec("UPDATE secret_envelopes SET created_at = NOW() - INTERVAL '31 days' WHERE chat_id = $1 AND ciphertext <> ''", [chatId]);
  await secret.runSecretMaintenance();
  await a.send(chatId, 'nuova');
  await a.flush(chatId);
  await b.catchUp(chatId);
  assert.deepEqual([b.getChat(chatId)!.last!.text, b.getChat(chatId)!.missing], ['nuova', 1]);

  await b.destroyAll();
  assert.deepEqual([diskB.vault.size, diskB.records.size], [0, 0]);
  await db.exec('DELETE FROM refresh_tokens WHERE id = $1', [dbb.session]);
  await a.send(chatId, 'nessuno legge');
  await a.flush(chatId);
  assert.equal(a.getChat(chatId)!.status, 'closed');
  assert.deepEqual([diskA.vault.size, diskA.records.size], [0, 0]);
  a.stop();
});
