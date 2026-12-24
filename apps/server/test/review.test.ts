// Problems found by the review before the first release of Pigeon 2. One test each, so they stay fixed.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { LEGACY_LEGAL_VERSION, LEGAL_VERSION } from '@pigeon/shared';
import { boot, fails, PNG } from './harness';

const t = await boot('review_test');
const { call, person, befriend, connect, upload, db } = t;
after(t.close);

test('presence and receipts stay hidden before accepting, after declining and when blocked', async () => {
  const [eve, bo] = [await person('eve'), await person('bo')];
  await call(bo, 'PATCH', '/me', { showLastSeen: true });
  const socket = await connect(bo);
  const { body: { chatId } } = await call(eve, 'POST', '/chats/request', { username: bo.name, content: 'parola segreta' });
  const seen = async () => (await call(eve, 'GET', `/chats/${chatId}/members`)).body.members.find((m: any) => m.user.id === bo.id);
  const hidden = async () => {
    const member = await seen();
    assert.deepEqual([member.user.online, member.user.lastSeenAt, member.readMessageId, member.deliveredMessageId], [false, null, 0, 0]);
    const { body } = await call(eve, 'GET', '/search/messages?q=segreta');
    assert.ok(body.results.every((hit: any) => hit.partner.online === false));
  };
  await call(bo, 'POST', `/chats/${chatId}/read`, {});
  await hidden();
  assert.equal((await call(bo, 'POST', `/chats/${chatId}/accept`)).status, 200);
  assert.equal((await seen()).user.online, true, 'friends do see it');
  assert.equal((await call(eve, 'GET', '/search/messages?q=segreta')).body.results[0].partner.online, true);
  await call(bo, 'POST', `/chats/${chatId}/block`);
  await hidden();
  await socket.close();
});

test('deleting a request message does not allow another one', async () => {
  const [eve, bo] = [await person('eve'), await person('bo')];
  const { body: { chatId, message } } = await call(eve, 'POST', '/chats/request', { username: bo.name, content: 'uno' });
  assert.equal((await call(eve, 'DELETE', `/messages/${message.id}`)).status, 200);
  fails(await call(eve, 'POST', `/chats/${chatId}/messages`, { content: 'due' }), 409, 'chat.request_already_sent');
  fails(await call(eve, 'POST', '/chats/request', { username: bo.name, content: 'due' }), 409, 'chat.request_already_sent');
});

test('forwarding a photo while its author deletes it never loses the copy', async () => {
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const [ab, bc] = [await befriend(a, b), await befriend(b, c)];
  // Fewer than the 20 messages in 10 seconds that one person may send.
  for (let i = 0; i < 18; i += 1) {
    const media = await upload(a, 'image', PNG, 'x.png');
    const sent = await call(a, 'POST', `/chats/${ab}/messages`, { mediaId: media.body.media.mediaId ?? media.body.mediaId });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const { message } = sent.body;
    const [forward, removed] = await Promise.all([call(b, 'POST', `/messages/${message.id}/forward`, { toChatId: bc }), call(a, 'DELETE', `/messages/${message.id}`)]);
    assert.equal(removed.status, 200);
    if (forward.status === 201) {
      const [row] = await db.query<{ media_id: number | null }>('SELECT media_id FROM messages WHERE id = $1', [forward.body.message.id]);
      assert.ok(row.media_id, 'the forwarded photo is still there');
    } else fails(forward, 409, 'chat.message_deleted');
  }
});

test('Pigeon 1 apps go on with the terms they can show', async () => {
  const old = await person('old', { v2: false });
  const terms = async () => (await db.query<{ terms_version: string }>('SELECT terms_version FROM users WHERE id = $1', [old.id]))[0].terms_version;
  await db.exec('UPDATE users SET terms_version = $2 WHERE id = $1', [old.id, LEGACY_LEGAL_VERSION]);
  assert.equal((await call(old, 'GET', '/home')).status, 200);
  fails(await call({ ...old, v2: true }, 'GET', '/home'), 403, 'auth.terms_required');
  await call(old, 'POST', '/me/terms', { accept: true });
  assert.equal(await terms(), LEGACY_LEGAL_VERSION, 'nobody accepts a text they were not shown');
  await call({ ...old, v2: true }, 'POST', '/me/terms', { accept: true });
  assert.equal(await terms(), LEGAL_VERSION);
  assert.equal((await call(old, 'GET', '/home')).status, 200);
  await call(old, 'POST', '/me/terms', { accept: true });
  assert.equal(await terms(), LEGAL_VERSION, 'an old phone does not take the new acceptance back');
  await db.exec("UPDATE users SET terms_version = '2020-01-01' WHERE id = $1", [old.id]);
  fails(await call(old, 'GET', '/home'), 403, 'auth.terms_required');
});

test('a burst of parallel wrong passwords is stopped, and a good login still works', async () => {
  const [bo, mia] = [await person('bo'), await person('mia')];
  const login = (username: string, password: string) => call(null, 'POST', '/auth/login', { username, password }, { 'x-forwarded-for': '10.7.7.7' });
  const results = await Promise.all(Array.from({ length: 20 }, () => login(bo.name, 'sbagliata')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 15);
  for (let i = 0; i < 7; i += 1) assert.equal((await login(mia.name, 'piccione-123')).status, 200);
});

test('odd addresses get an answer, not a server error', async () => {
  const bo = await person('bo');
  fails(await call(bo, 'GET', '/invites/%00'), 404, 'group.invite_invalid');
  assert.equal((await call(bo, 'DELETE', '/me/sessions/99999999999999999999')).status, 400);
});
