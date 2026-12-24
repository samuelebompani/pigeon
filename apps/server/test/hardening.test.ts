// Limits, sessions and leftovers found by the security review. One test each, so they stay fixed.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { LEGACY_LEGAL_VERSION, LEGAL_VERSION } from '@pigeon/shared';
import { boot, fails, PNG, settle, type Person } from './harness';

const t = await boot('hardening_test');
const { call, raw, person, befriend, group, say, upload, db } = t;
const { passwordThreadRunning } = await import('../src/auth');
const { recoveryMail } = await import('../src/mail');
const { setPreviewFetcher } = await import('../src/message-service');
after(t.close);

const PASSWORD = 'piccione-123';
const count = (list: number[], value: number) => list.filter((entry) => entry === value).length;
const login = (username: string, password = PASSWORD, ip = '10.8.0.1') =>
  call(null, 'POST', '/auth/login', { username, password }, { 'x-forwarded-for': ip });
const refresh = (refreshToken: string) => call(null, 'POST', '/auth/refresh', { refreshToken });

test('good logins are limited too, and passwords are checked outside the main thread', async () => {
  const [ada, bo] = [await person('ada'), await person('bo')];
  const results: number[] = [];
  for (let i = 0; i < 22; i += 1) results.push((await login(ada.name)).status);
  assert.deepEqual([count(results, 200), count(results, 429)], [20, 2]);
  assert.equal((await login(bo.name)).status, 200, 'somebody else on the same address is not affected');
  assert.equal(passwordThreadRunning(), true);
});

test('spelling a name with another capital letter does not reset the limit', async () => {
  const mimi = await person('mimi');
  for (let i = 0; i < 5; i += 1) assert.equal((await login(mimi.name, 'sbagliata', `10.8.1.${i}`)).status, 401);
  assert.equal((await login(mimi.name.replace('i', 'İ'), 'sbagliata', '10.8.1.9')).status, 429);
});

test('a new password keeps this device and its sealed letters, and signs out the others', async () => {
  const [ada, bo] = [await person('ada'), await person('bo')];
  await befriend(ada, bo);
  const key = (n: number) => Buffer.alloc(32, n).toString('base64');
  const { body: { chat } } = await call(ada, 'POST', '/secret', { username: bo.name, publicKey: key(1) });
  assert.equal((await call(bo, 'POST', `/secret/${chat.chatId}/accept`, { publicKey: key(2) })).status, 200);
  const other = (await login(ada.name, PASSWORD, '10.8.2.1')).body;

  const changed = await call(ada, 'POST', '/me/password', { currentPassword: PASSWORD, newPassword: 'nuova-password-1' });
  assert.equal(changed.status, 200);
  const now: Person = { ...ada, token: changed.body.accessToken };
  for (const viewer of [now, bo]) {
    const { body } = await call(viewer, 'GET', '/secret');
    assert.deepEqual([body.chats[0].status, body.chats[0].thisDevice], ['accepted', true]);
  }
  assert.equal((await call(ada, 'GET', '/me')).status, 401, 'the old access token is refused');
  assert.equal((await refresh(other.refreshToken)).status, 401, 'the other device is signed out');
  assert.equal((await call(now, 'GET', '/me/sessions')).body.sessions.length, 1);
  assert.equal((await refresh(changed.body.refreshToken)).status, 200);
});

test('the refresh token from before a new password stops working at once', async () => {
  const ada = await person('ada');
  const mine = (await login(ada.name, PASSWORD, '10.8.2.2')).body;
  const changed = await call({ ...ada, token: mine.accessToken }, 'POST', '/me/password', { currentPassword: PASSWORD, newPassword: 'nuova-password-1' });
  assert.equal(changed.status, 200);
  assert.equal((await refresh(mine.refreshToken)).status, 401);
});

test('a lost refresh answer can be asked again much later, until the new tokens are used', async () => {
  const ada = await person('ada');
  const later = () => db.exec(
    "UPDATE refresh_tokens SET rotated_at = rotated_at - INTERVAL '10 minutes', last_used_at = last_used_at - INTERVAL '10 minutes' WHERE user_id = $1",
    [ada.id],
  );
  const first = (await login(ada.name, PASSWORD, '10.8.3.1')).body.refreshToken;
  const lost = await refresh(first);
  await later();
  const again = await refresh(first);
  assert.deepEqual([again.status, again.body.refreshToken], [200, lost.body.refreshToken]);
  assert.equal((await call({ ...ada, token: again.body.accessToken }, 'GET', '/me')).status, 200);
  assert.equal((await refresh(first)).status, 200, 'a parallel refresh within a minute still works');
  await later();
  assert.equal((await refresh(first)).status, 401, 'the answer arrived: the old token is over');

  const next = await refresh(again.body.refreshToken);
  await refresh(next.body.refreshToken);
  await later();
  assert.equal((await refresh(again.body.refreshToken)).status, 401, 'its successor was used');
});

test('parallel guesses cannot pass the password limit of a signed-in device', async () => {
  const ada = await person('ada');
  const codes = async (method: string, route: string, body: object) =>
    (await Promise.all(Array.from({ length: 15 }, () => call(ada, method, route, body)))).map((r) => r.status);
  const change = await codes('POST', '/me/password', { currentPassword: 'sbagliata-1', newPassword: 'nuova-password-1' });
  assert.deepEqual([count(change, 400), count(change, 429)], [5, 10]);
  const erase = await codes('DELETE', '/me', { password: 'sbagliata-1' });
  assert.deepEqual([count(erase, 400), count(erase, 429)], [5, 10]);
});

test('parallel requests cannot pass the daily limit of new contacts', async () => {
  const eve = await person('eve');
  await db.exec('UPDATE users SET created_at = NOW() WHERE id = $1', [eve.id]);
  const people = [];
  for (let i = 0; i < 8; i += 1) people.push(await person('bersaglio'));
  const results = await Promise.all(people.map((p) => call(eve, 'POST', '/chats/request', { username: p.name, content: 'spam' })));
  assert.deepEqual([count(results.map((r) => r.status), 201), count(results.map((r) => r.status), 429)], [2, 6]);
});

test('only a few voice notes at a time are read into memory, and bad ones count', async () => {
  const ada = await person('ada');
  const send = async (type: string) => {
    const form = new FormData();
    form.append('durationMs', '1000');
    form.append('file', new Blob([Buffer.alloc(1024 * 1024)], { type }), 'x');
    const res = await raw(ada, 'POST', '/api/media/voice', { body: form });
    await res.arrayBuffer();
    return res.status;
  };
  // Four uploads that never end hold the four places, however fast or slow this machine is.
  const finish: Array<() => void> = [];
  const held = Array.from({ length: 4 }, () => raw(ada, 'POST', '/api/media/voice', {
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    body: new ReadableStream({ start: (c) => { c.enqueue(Buffer.from('--x\r\n')); finish.push(() => c.close()); } }),
  }).then(async (res) => { await res.arrayBuffer(); return res.status; }));
  await settle(400);
  assert.equal(await send('text/plain'), 429, 'the fifth is refused while four are being read');
  for (const end of finish) end();
  assert.deepEqual(await Promise.all(held), [400, 400, 400, 400]);
  assert.equal(await send('audio/webm'), 201, 'and the places are given back');
  for (let i = 0; i < 60; i += 1) await send('text/plain');
  assert.equal(await send('audio/webm'), 429);
});

test('thumbnails count towards the storage of an account', async () => {
  const ada = await person('ada');
  const res = await upload(ada, 'image', PNG, 'x.png', { thumb: new Blob([PNG, Buffer.alloc(100_000)]) });
  assert.deepEqual([res.status, res.body.media.sizeBytes], [201, PNG.length], 'apps see the size of the file itself');
  const [{ thumb }] = await db.query<{ thumb: number }>('SELECT thumb_bytes AS thumb FROM media WHERE user_id = $1', [ada.id]);
  assert.equal(thumb, PNG.length + 100_000);
  await db.exec('UPDATE media SET thumb_bytes = 2147483647 WHERE user_id = $1', [ada.id]);
  fails(await upload(ada, 'image', PNG, 'x.png'), 413, 'media.quota_exceeded');
});

test('edits, reactions and searches have a limit, and few link previews load at once', async () => {
  const [ada, bo] = [await person('ada'), await person('bo')];
  const chatId = await befriend(ada, bo);
  let [running, most, total] = [0, 0, 0];
  setPreviewFetcher(async () => {
    running += 1;
    total += 1;
    most = Math.max(most, running);
    await settle(20);
    running -= 1;
    return null;
  });
  const message = await say(ada, chatId, 'x');
  const edits = await Promise.all(Array.from({ length: 40 }, (_, i) => call(ada, 'PATCH', `/messages/${message.id}`, { content: `https://example.com/${i}` })));
  assert.deepEqual([count(edits.map((r) => r.status), 200), count(edits.map((r) => r.status), 429)], [30, 10]);
  await settle(400);
  assert.deepEqual([most, total], [4, 30]);

  const many = async (n: number, run: () => Promise<{ status: number }>) => {
    const statuses: number[] = [];
    for (let i = 0; i < n; i += 1) statuses.push((await run()).status);
    return count(statuses, 429);
  };
  assert.equal(await many(62, () => call(ada, 'POST', `/messages/${message.id}/reactions`, { emoji: '👍' })), 2);
  assert.equal(await many(15, () => call(ada, 'GET', '/search/messages?q=coo')), 0);
  assert.equal(await many(17, () => call(ada, 'GET', `/chats/${chatId}/search?q=coo`)), 2, 'both searches share the limit');
  assert.equal((await call(bo, 'GET', '/search/messages?q=coo')).status, 200);
});

test('no name of a deleted account stays in a group', async () => {
  const [ada, bo, carla, dino] = [await person('ada'), await person('bo'), await person('carla'), await person('dino')];
  const chatId = await group(ada, [bo]);
  await befriend(ada, carla);
  await befriend(ada, dino);
  await call(carla, 'PATCH', '/me', { displayName: 'Carla Rossi' });
  await call(dino, 'PATCH', '/me', { displayName: 'Dino Bianchi' });
  assert.equal((await call(ada, 'POST', `/chats/${chatId}/members`, { usernames: [carla.name, dino.name] })).status, 200);
  await call(carla, 'PATCH', '/me', { displayName: 'Altro nome' });
  const names = async () => (await call(bo, 'GET', `/chats/${chatId}/messages`)).body.messages.map((m: any) => m.system?.targetName).filter(Boolean);
  assert.equal((await call(carla, 'DELETE', '/me', { password: PASSWORD })).status, 200);
  assert.match((await names()).join('|'), /^(— , |—, )Dino Bianchi$|^Dino Bianchi, —$/, 'the other person keeps theirs');
  assert.equal((await call(dino, 'DELETE', '/me', { password: PASSWORD })).status, 200);
  assert.deepEqual(await names(), ['—, —']);
});

test('the name of a pigeon stays in its chat', async () => {
  const [ada, bo, eve] = [await person('ada'), await person('bo'), await person('eve')];
  const chatId = await befriend(ada, bo);
  const nest = (who: Person, body: object) => call(who, 'POST', `/chats/${chatId}/pigeon`, body);
  const adopt = async () => {
    assert.equal((await nest(ada, { action: 'request' })).status, 200);
    assert.equal((await nest(bo, { action: 'accept' })).status, 200);
  };
  const known = async (name: string) => (await db.query('SELECT 1 FROM pigeon_registry WHERE name = $1', [name])).length;
  await adopt();
  assert.equal((await nest(ada, { action: 'rename', name: 'Nome Segreto' })).status, 200);
  await adopt();
  const { body } = await call(eve, 'GET', '/dovecote');
  assert.ok(body.pigeons.some((p: any) => p.origin === 'returned'));
  assert.ok(!JSON.stringify(body).includes('Nome Segreto'));
  assert.equal(await known('Nome Segreto'), 0);
  await nest(ada, { action: 'rename', name: 'Altro Segreto' });
  await db.exec('UPDATE users SET is_admin = TRUE WHERE id = $1', [eve.id]);
  assert.deepEqual((await call(eve, 'GET', '/admin/stats')).body.pigeons.names, []);
  assert.equal((await call(ada, 'DELETE', '/me', { password: PASSWORD })).status, 200);
  assert.equal(await known('Altro Segreto'), 0, 'gone with the account');
});

test('one can delete an own message after leaving the group, and nothing else', async () => {
  const [ada, bo] = [await person('ada'), await person('bo')];
  const chatId = await group(ada, [bo]);
  const quoted = await say(ada, chatId, 'di Ada');
  const mine = await say(bo, chatId, 'di Bo', { replyToId: quoted.id });
  assert.equal((await call(bo, 'DELETE', `/chats/${chatId}/members/${bo.id}`)).status, 200);
  fails(await call(bo, 'DELETE', `/messages/${quoted.id}`), 404, 'chat.message_not_found');
  fails(await call(bo, 'PATCH', `/messages/${mine.id}`, { content: 'no' }), 404, 'chat.message_not_found');
  const gone = await call(bo, 'DELETE', `/messages/${mine.id}`);
  assert.deepEqual([gone.status, gone.body.message.replyTo], [200, null]);
  const seen = (await call(ada, 'GET', `/chats/${chatId}/messages`)).body.messages.find((m: any) => m.id === mine.id);
  assert.deepEqual([seen.content, Boolean(seen.deletedAt)], ['', true]);
});

test('the recovery mail speaks the language of the account', () => {
  const english = recoveryMail('ada', '123456', 'en');
  assert.equal(english.subject, 'Pigeon — recovery code');
  assert.match(english.text, /^Hi ada,[^]*123456[^]*works once[^]*If you did not ask for it, ignore this email\.$/);
  assert.match(english.html, /lang="en"[^]*123456/);
  for (const locale of ['it', 'fr', '']) assert.equal(recoveryMail('ada', '123456', locale).subject, 'Pigeon — codice di recupero');
  assert.match(recoveryMail('<b>', '123456', 'it').html, /Ciao &lt;b&gt;,/);
});

test('a Pigeon 1 app is not asked again for terms it has accepted', async () => {
  const old = await person('old', { v2: false });
  await db.exec("UPDATE users SET terms_version = '2020-01-01' WHERE id = $1", [old.id]);
  const asks = (res: { body: any }) => res.body.user.needsTermsAcceptance as boolean;
  const device = { 'x-pigeon-client': '2' };
  assert.equal(asks(await call(old, 'GET', '/me')), true);
  assert.equal(asks(await call(old, 'POST', '/me/terms', { accept: true })), false);
  const signIn = await call(old, 'POST', '/auth/login', { username: old.name, password: PASSWORD }, { 'x-forwarded-for': '10.8.4.1' });
  const answers = [
    signIn,
    await call(old, 'POST', '/auth/refresh', { refreshToken: signIn.body.refreshToken }),
    await call(old, 'GET', '/me'),
    await call(old, 'PATCH', '/me', { bio: 'coo' }),
    await call(old, 'POST', '/me/email', { email: '', password: PASSWORD }),
  ];
  assert.deepEqual(answers.map(asks), answers.map(() => false));
  assert.equal(asks(await call({ ...old, v2: true }, 'GET', '/me')), true, 'the new app shows the new text');
  assert.equal(asks(await call(null, 'POST', '/auth/login', { username: old.name, password: PASSWORD }, { ...device, 'x-forwarded-for': '10.8.4.2' })), true);
  const [row] = await db.query<{ terms_version: string }>('SELECT terms_version FROM users WHERE id = $1', [old.id]);
  assert.notEqual(LEGACY_LEGAL_VERSION, LEGAL_VERSION);
  assert.equal(row.terms_version, LEGACY_LEGAL_VERSION);
});
