// What random requests, cut connections and unlucky timing have found. One test each, so it stays fixed.
import assert from 'node:assert/strict';
import net from 'node:net';
import { after, test } from 'node:test';
import { boot, fails, files, PNG, settle } from './harness';

const t = await boot('fuzz_test');
const { call, person, befriend, group, say, db } = t;
const { tx } = db;
const errors: unknown[][] = [];
const original = console.error;
console.error = (...args: unknown[]) => { errors.push(args); };
after(async () => { console.error = original; await t.close(); });

test('a connection cut in the middle of a request is not an error of the server', async () => {
  const { port } = new URL(t.base);
  await Promise.all(Array.from({ length: 5 }, () => new Promise<void>((resolve) => {
    const socket = net.connect(Number(port), '127.0.0.1', () => {
      socket.write('POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{"username":"a');
      setTimeout(() => { socket.destroy(); resolve(); }, 60);
    });
  })));
  await settle(300);
  assert.equal(errors.length, 0, String(errors[0]));
});

test('long names do not stay in memory behind the limits', async () => {
  const { typedKey } = await import('../src/ratelimit');
  const keys: string[] = [];
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 300; i += 1) keys.push(typedKey(JSON.parse(`"${`${i}`.padStart(250_000, 'x')}"`)));
  assert.ok(process.memoryUsage().heapUsed - before < 60e6, 'the original texts would take 75 MB');
  assert.equal(keys.length, 300);
});

test('a contact request over the limit does not arrive empty', async () => {
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const chatId = await befriend(a, b);
  for (let i = 0; i < 40; i += 1) if ((await call(a, 'POST', `/chats/${chatId}/messages`, { content: `${i}` })).status === 429) break;
  fails(await call(a, 'POST', '/chats/request', { username: c.name, content: 'ciao' }), 429, 'chat.rate_limited');
  assert.equal((await call(c, 'GET', '/home')).body.incoming.length, 0);
});

test('a refused change of the profile saves nothing, and a name must be visible', async () => {
  const a = await person('a');
  assert.equal((await call(a, 'PATCH', '/me', { username: 'nome_nuovo_1', avatarColor: 'boh' })).status, 400);
  assert.equal((await call(a, 'GET', '/me')).body.user.username, a.name);
  assert.equal((await call(a, 'PATCH', '/me', { displayName: '\u200b\u200d\u3164' })).body.user.displayName, null);
  assert.equal((await call(a, 'PATCH', '/me', { displayName: '👩‍🚀 Ada' })).body.user.displayName, '👩‍🚀 Ada');
  fails(await call(a, 'POST', '/chats/group', { title: '\u200b', usernames: [] }), 400, 'group.title_invalid');
});

test('a transaction that Postgres stops for a deadlock runs again', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const swap = (first: number, second: number) => tx(async (client) => {
    await client.query('UPDATE users SET bio = bio WHERE id = $1', [first]);
    await settle(80);
    await client.query('UPDATE users SET bio = bio WHERE id = $1', [second]);
  });
  await Promise.all([swap(a.id, b.id), swap(b.id, a.id)]);
});

test('deleting an account while it is busy elsewhere leaves nothing behind', async () => {
  for (let round = 0; round < 4; round += 1) {
    const [gone, friend] = [await person('g'), await person('f')];
    await group(gone, [friend]);
    const busy = Array.from({ length: 6 }, async (_, i) => {
      await settle(i * 12);
      await call(gone, 'POST', '/chats/group', { title: `G${i}`, usernames: [friend.name] });
      await t.upload(gone, 'image', PNG, 'p.png').catch(() => undefined);
    });
    const [res] = await Promise.all([settle(20).then(() => call(gone, 'DELETE', '/me', { password: 'piccione-123' })), ...busy]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  await settle();
  const orphans = await db.query("SELECT id FROM chats c WHERE kind = 'group' AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.chat_id = c.id AND m.role = 'owner' AND m.left_at IS NULL)");
  assert.deepEqual(orphans, []);
  assert.deepEqual([...await files(t.uploads)], []);
  assert.deepEqual(errors, []);
});

test('somebody who asks and never reads is disconnected', async () => {
  const a = await person('a');
  const { port } = new URL(t.base);
  const { randomBytes } = await import('node:crypto');
  const closed = await new Promise<boolean>((resolve) => {
    const socket = net.connect(Number(port), '127.0.0.1');
    const timer = setTimeout(() => { socket.destroy(); resolve(false); }, 15_000);
    socket.on('close', () => { clearTimeout(timer); resolve(true); });
    socket.on('error', () => undefined);
    socket.write(`GET /ws?token=${a.token}&client=2 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`);
    socket.once('data', () => {
      socket.pause();
      const text = Buffer.from('{"type":"ping"}');
      const frame = Buffer.concat([Buffer.from([0x81, 0x80 | text.length, 0, 0, 0, 0]), text]); // a mask of zeros
      const many = Buffer.concat(Array.from({ length: 5000 }, () => frame));
      const pump = () => { if (!socket.destroyed) socket.write(many, () => setImmediate(pump)); };
      pump();
    });
  });
  assert.equal(closed, true);
});

test('exports are limited, and complete', async () => {
  const a = await person('a');
  const all = await Promise.all(Array.from({ length: 6 }, () => call(a, 'GET', '/me/export')));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 200, 200, 200, 429]);
  assert.ok(JSON.stringify(all[0].body).includes(a.name));
});

test('acting on somebody deleted a moment earlier says so, without blaming the server', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { id } = await say(b, chatId, 'ciao');
  // The account disappears between the checks and the write, as when it is deleted from another device.
  await db.exec(`CREATE FUNCTION late() RETURNS trigger AS $$ BEGIN RAISE foreign_key_violation; END $$ LANGUAGE plpgsql;
    CREATE TRIGGER late BEFORE INSERT ON message_reactions FOR EACH ROW EXECUTE FUNCTION late()`);
  try {
    fails(await call(a, 'POST', `/messages/${id}/reactions`, { emoji: '👍' }), 404, 'common.gone');
  } finally {
    await db.exec('DROP TRIGGER late ON message_reactions; DROP FUNCTION late()');
  }
});
