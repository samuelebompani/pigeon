// Who reacted, the postcard album, the answer the pigeon pecks, chats marked as unread.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { boot, fails, settle, type Person } from './harness';

const t = await boot('small_things_test');
const { call, say, person, befriend, group, connect, db } = t;
after(t.close);

async function adopt(a: Person, b: Person, chatId: number): Promise<void> {
  const { body } = await call(a, 'GET', '/dovecote');
  const asked = await call(a, 'POST', `/chats/${chatId}/pigeon`, { action: 'request', poolId: body.pigeons[0].id });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal((await call(b, 'POST', `/chats/${chatId}/pigeon`, { action: 'accept' })).status, 200);
}
const askPoll = async (who: Person, chatId: number, options = ['a', 'b', 'c']) =>
  (await call(who, 'POST', `/chats/${chatId}/messages`, { poll: { question: 'Dove?', options } })).body.message.id as number;
const peck = (who: Person, id: number) => call(who, 'POST', `/messages/${id}/poll/peck`);

test('reactions say who, in order, for everybody', async () => {
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const chatId = await group(a, [b, c]);
  const { id } = await say(a, chatId, 'ciao');
  for (const [who, emoji] of [[b, '🔥'], [c, '🔥'], [a, '👍']] as const) await call(who, 'POST', `/messages/${id}/reactions`, { emoji });
  for (const who of [a, b, c]) {
    const seen = (await call(who, 'GET', `/chats/${chatId}`)).body.messages.find((m: any) => m.id === id);
    assert.deepEqual(seen.reactions.map((r: any) => [r.emoji, r.count, r.userIds]), [['🔥', 2, [b.id, c.id]], ['👍', 1, [a.id]]]);
  }
});

test('the album has landed postcards only, and nothing from before somebody joined', async () => {
  const [a, b, late] = [await person('a'), await person('b'), await person('l')];
  const chatId = await group(a, [b]);
  await adopt(a, b, chatId);
  const album = async (who: Person) => (await call(who, 'GET', `/chats/${chatId}/media?kind=postcard`)).body.messages.map((m: any) => m.id);
  const send = async (text: string) => (await say(a, chatId, text, { postcard: { design: 'sea', flightSeconds: 600 } })).id;
  const land = (id: number) => db.exec('UPDATE postcards SET landed_at = NOW() WHERE message_id = $1', [id]);
  const first = await send('uno');
  assert.deepEqual([await album(a), await album(b)], [[], []], 'in the air: nobody');
  await land(first);
  await befriend(a, late);
  await call(a, 'POST', `/chats/${chatId}/members`, { usernames: [late.name] });
  const second = await send('due');
  await land(second);
  assert.deepEqual([await album(a), await album(b), await album(late)], [[second, first], [second, first], [second]]);
  await call(a, 'DELETE', `/messages/${second}`);
  assert.deepEqual([await album(b), await album(late)], [[first], []]);
  fails(await call(await person('x'), 'GET', `/chats/${chatId}/media?kind=postcard`), 404, 'chat.not_found');
});

test('the pigeon pecks one of the most voted answers, once', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const first = await askPoll(a, chatId);
  fails(await peck(a, first), 409, 'pigeon.conflict_no_active');
  await adopt(a, b, chatId);
  await call(b, 'POST', `/messages/${first}/vote`, { options: [2] });
  const { status, body } = await peck(a, first);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.message.poll.pigeonPick, body.message.poll.totalVoters], [2, 1], 'it is not a vote');
  await call(a, 'POST', `/messages/${first}/vote`, { options: [0] });
  assert.equal((await peck(b, first)).body.message.poll.pigeonPick, 2, 'it never changes its mind');

  const second = await askPoll(b, chatId, ['1', '2', '3', '4', '5', '6', '7', '8']);
  const socket = await connect(b);
  const picks = await Promise.all(Array.from({ length: 10 }, (_, i) => peck(i % 2 ? a : b, second)));
  assert.equal(new Set(picks.map((r) => r.body.message.poll.pigeonPick)).size, 1, 'the first peck wins');
  await socket.waitFor((e) => e.type === 'message:updated' && e.message.id === second && e.message.poll.pigeonPick !== null);

  const closed = await askPoll(a, chatId);
  await call(a, 'POST', `/messages/${closed}/poll/close`);
  fails(await peck(a, closed), 409, 'poll.closed');
  fails(await peck(a, (await say(a, chatId, 'no')).id), 400, 'poll.not_found');
  fails(await peck(await person('x'), second), 404, 'chat.message_not_found');
  const away = await askPoll(a, chatId);
  await say(a, chatId, 'ciao', { postcard: { design: 'sea', flightSeconds: 600 } });
  fails(await peck(a, away), 409, 'pigeon.away');
  await call(b, 'POST', `/chats/${chatId}/block`);
  fails(await peck(a, away), 409, 'chat.blocked');
});

test('marked as unread: only for me, until I read', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { id } = await say(b, chatId, 'ciao');
  await call(a, 'POST', `/chats/${chatId}/read`, { lastMessageId: id });
  const socket = await connect(a);
  const other = await connect(b);
  const marked = async (who: Person) => (await call(who, 'GET', '/home')).body.conversations.find((c: any) => c.chatId === chatId).settings.markedUnread;
  assert.equal(await marked(a), false);
  assert.equal((await call(a, 'PATCH', `/chats/${chatId}/settings`, { markedUnread: true })).body.settings.markedUnread, true);
  await call(a, 'PATCH', `/chats/${chatId}/settings`, { pinned: true });
  assert.deepEqual([await marked(a), await marked(b)], [true, false], 'other settings leave it alone');
  await call(a, 'POST', `/chats/${chatId}/read`, { lastMessageId: id });
  assert.equal(await marked(a), false);
  await socket.waitFor((e) => e.type === 'chat:settings' && e.settings.markedUnread === false && e.settings.pinned);
  await settle();
  assert.ok(!other.events.some((e) => e.type === 'chat:settings'));
});

test('the chat list knows that the pigeon is out, until it lands', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  await adopt(a, b, chatId);
  const away = async (who: Person) => (await call(who, 'GET', '/home')).body.conversations.find((c: any) => c.chatId === chatId).awayUntil;
  assert.equal(await away(a), null);
  const { id, postcard } = await say(a, chatId, 'ciao', { postcard: { design: 'sea', flightSeconds: 600 } });
  assert.deepEqual([await away(a), await away(b)], [postcard.arrivesAt, postcard.arrivesAt]);
  await db.exec('UPDATE postcards SET landed_at = NOW() WHERE message_id = $1', [id]);
  assert.equal(await away(b), null);
});

test('the list says what was already delivered, and history comes in bigger pages when asked', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { id } = await say(a, chatId, 'ciao');
  const mine = async () => (await call(b, 'GET', '/home')).body.conversations.find((c: { chatId: number }) => c.chatId === chatId).deliveredId;
  assert.ok((await mine()) < id);
  await call(b, 'POST', `/chats/${chatId}/delivered`, { lastMessageId: id });
  assert.equal(await mine(), id);
  await db.query("INSERT INTO messages (chat_id, user_id, content) SELECT $1, $2, 'riga ' || n FROM generate_series(1, 260) n RETURNING id", [chatId, a.id]);
  const page = async (extra: string) => (await call(b, 'GET', `/chats/${chatId}/messages?before=2000000000${extra}`)).body.messages.length;
  assert.equal(await page(''), 50);
  assert.equal(await page('&limit=200'), 200);
  assert.equal(await page('&limit=100000'), 50);
});
