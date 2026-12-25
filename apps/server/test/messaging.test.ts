// Direct chats, messages, receipts, polls, secret chats staying out of the way, old apps.
// TEST_DATABASE_URL=postgres://... npx tsx --test test/messaging.test.ts
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { romeDay, XP_REWARDS } from '@pigeon/shared';
import { boot, fails, PNG, settle } from './harness';

const t = await boot('messaging_test');
const { call, say, person, befriend, connect, db } = t;
after(t.close);

const texts = (res: { body: any }) => res.body.messages.map((m: any) => m.content);

test('request flow: outsiders get nothing, only one message before accepting', async () => {
  const [ada, bo, eve] = [await person('ada'), await person('bo'), await person('eve')];
  const { body: { chatId } } = await call(ada, 'POST', '/chats/request', { username: bo.name, content: 'ciao' });
  fails(await call(ada, 'POST', `/chats/${chatId}/messages`, { content: 'ancora' }), 409, 'chat.request_already_sent');
  fails(await call(ada, 'POST', `/chats/${chatId}/accept`), 400, 'chat_request.accept_own');
  assert.equal((await call(bo, 'GET', '/home')).body.incoming.length, 1);
  assert.equal((await call(bo, 'POST', `/chats/${chatId}/accept`)).status, 200);
  const { id } = await say(bo, chatId, 'eccomi');

  for (const [method, route, body] of [
    ['GET', `/chats/${chatId}`], ['GET', `/chats/${chatId}/messages`], ['GET', `/chats/${chatId}/search?q=ciao`],
    ['GET', `/chats/${chatId}/members`], ['GET', `/chats/${chatId}/media`], ['POST', `/chats/${chatId}/messages`, { content: 'x' }],
    ['POST', `/chats/${chatId}/read`, {}], ['POST', `/chats/${chatId}/typing`, { typing: true }], ['POST', `/chats/${chatId}/block`],
    ['PATCH', `/chats/${chatId}/settings`, { archived: true }], ['POST', `/chats/${chatId}/pin`, { messageId: id }],
    ['POST', `/chats/${chatId}/disappearing`, { seconds: 0 }], ['POST', `/chats/${chatId}/report`, { reason: 'spam' }],
  ] as Array<[string, string, object?]>) {
    fails(await call(eve, method, route, body), 404, 'chat.not_found');
  }
  for (const [method, route, body] of [
    ['PATCH', `/messages/${id}`, { content: 'x' }], ['DELETE', `/messages/${id}`], ['POST', `/messages/${id}/reactions`, { emoji: '👍' }],
    ['POST', `/messages/${id}/bookmark`], ['POST', `/messages/${id}/forward`, { toChatId: chatId }], ['POST', `/messages/${id}/vote`, { options: [0] }],
  ] as Array<[string, string, object?]>) {
    fails(await call(eve, method, route, body), 404, 'chat.message_not_found');
  }
  assert.deepEqual((await call(eve, 'GET', '/search/messages?q=eccomi')).body.results, []);
  fails(await call(ada, 'PATCH', `/messages/${id}`, { content: 'x' }), 403, 'chat.not_own_message');
  fails(await call(ada, 'DELETE', `/messages/${id}`), 403, 'chat.not_own_message');
  fails(await call(null, 'GET', '/home'), 401, 'auth.required');
});

test('two people asking each other at the same moment end up in one chat', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const results = await Promise.all([
    call(a, 'POST', '/chats/request', { username: b.name, content: 'io' }),
    call(b, 'POST', '/chats/request', { username: a.name, content: 'io' }),
    call(a, 'POST', '/chats/request', { username: b.name, content: 'io di nuovo' }),
  ]);
  assert.ok(results.every((r) => r.status < 500), JSON.stringify(results.map((r) => r.body)));
  const [{ n }] = await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM chats WHERE user_a_id = $1 AND user_b_id = $2', [a.id, b.id]);
  assert.equal(n, 1);
});

test('a retry with the same clientId returns the first message and stays silent', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const socket = await connect(b);
  const send = () => call(a, 'POST', `/chats/${chatId}/messages`, { content: 'una volta sola', clientId: 'retry-0001' });
  const results = await Promise.all([send(), send(), send(), send()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 200, 201]);
  assert.equal(new Set(results.map((r) => r.body.message.id)).size, 1);
  assert.equal((await send()).status, 200);
  assert.equal(results[0].body.message.clientId, 'retry-0001');
  await socket.waitFor((e) => e.type === 'message:new');
  await settle();
  assert.equal(socket.events.filter((e) => e.type === 'message:new').length, 1);
  // The same id from somebody else is a different message.
  assert.equal((await call(b, 'POST', `/chats/${chatId}/messages`, { content: 'mio', clientId: 'retry-0001' })).status, 201);
});

test('text limits, unstorable characters and bad ids answer 4xx, never 500', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'x'.repeat(4001) }), 400, 'chat.message_too_long');
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { content: '  ' }), 400, 'chat.message_invalid');
  assert.equal((await say(a, chatId, 'x'.repeat(4000))).content.length, 4000);
  assert.equal((await say(a, chatId, 'a\0b\ud800c')).content.startsWith('ab'), true);
  assert.equal((await call(a, 'GET', '/chats/99999999999')).status, 404);
  assert.equal((await call(a, 'GET', '/chats/abc')).status, 404);
  assert.equal((await call(a, 'POST', `/messages/99999999999/bookmark`)).status, 404);
  assert.equal((await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'r', replyToId: 9e15 })).status, 400);
  assert.equal((await call(a, 'GET', `/chats/${chatId}/search?q=%00`)).status, 400);
  assert.equal((await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'x'.repeat(400_000) })).status, 413);
});

test('delivered and read marks reach the sender, and respect read_receipts', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const [sa, sb2] = [await connect(a), await connect(b)];
  const m1 = await say(a, chatId, 'uno');
  await call(b, 'POST', `/chats/${chatId}/delivered`, { lastMessageId: m1.id });
  assert.equal((await sa.waitFor((e) => e.type === 'chat:delivered')).deliveredMessageId, m1.id);
  let state = (await call(a, 'GET', `/chats/${chatId}`)).body;
  assert.equal(state.partnerDeliveredMessageId, m1.id);
  await call(b, 'POST', `/chats/${chatId}/read`, { lastMessageId: m1.id });
  assert.equal((await sa.waitFor((e) => e.type === 'chat:read')).lastReadMessageId, m1.id);
  assert.equal((await sb2.waitFor((e) => e.type === 'chat:read')).lastReadMessageId, m1.id); // own other device

  await call(b, 'PATCH', '/me', { readReceipts: false });
  const m2 = await say(a, chatId, 'due');
  sa.events.length = 0;
  await call(b, 'POST', `/chats/${chatId}/read`, { lastMessageId: m2.id });
  await sa.waitFor((e) => e.type === 'chat:delivered' && e.deliveredMessageId === m2.id);
  await settle();
  assert.ok(!sa.events.some((e) => e.type === 'chat:read'));
  state = (await call(a, 'GET', `/chats/${chatId}`)).body;
  assert.equal(state.partnerDeliveredMessageId, m2.id);
  assert.ok(state.partnerReadMessageId < m2.id);
  // A mark from the future only counts up to what exists, and never goes back.
  await call(b, 'POST', `/chats/${chatId}/delivered`, { lastMessageId: m2.id + 1000 });
  await call(b, 'POST', `/chats/${chatId}/delivered`, { lastMessageId: m1.id });
  assert.equal((await call(a, 'GET', `/chats/${chatId}`)).body.partnerDeliveredMessageId, m2.id);
});

test('the list knows the ticks without opening the chat, by the same rules, and only for new apps', async () => {
  const [a, b, c, d] = [await person('a'), await person('b'), await person('c'), await person('d')];
  const chatId = await befriend(a, b);
  const listed = async (id = chatId) => (await call(a, 'GET', '/home')).body.conversations.find((x: any) => x.chatId === id).receipts;
  const m1 = await say(a, chatId, 'uno');
  assert.ok((await listed()).deliveredMessageId < m1.id);
  await call(b, 'POST', `/chats/${chatId}/delivered`, { lastMessageId: m1.id });
  assert.deepEqual([(await listed()).readMessageId < m1.id, (await listed()).deliveredMessageId], [true, m1.id]);
  await call(b, 'POST', `/chats/${chatId}/read`, { lastMessageId: m1.id });
  assert.deepEqual(await listed(), { readMessageId: m1.id, deliveredMessageId: m1.id });

  // Receipts off: never more than delivered.
  await call(b, 'PATCH', '/me', { readReceipts: false });
  assert.deepEqual(await listed(), { readMessageId: 0, deliveredMessageId: m1.id });

  // A group counts when everybody has it, and somebody who blocked me tells nothing.
  const flock = await t.group(a, [c, d]);
  const g1 = await say(a, flock, 'a tutti');
  await call(c, 'POST', `/chats/${flock}/read`, { lastMessageId: g1.id });
  assert.ok((await listed(flock)).readMessageId < g1.id);
  await call(d, 'POST', `/chats/${flock}/read`, { lastMessageId: g1.id });
  assert.deepEqual(await listed(flock), { readMessageId: g1.id, deliveredMessageId: g1.id });
  const withC = (await call(a, 'GET', '/home')).body.conversations.find((x: any) => x.partner?.id === c.id).chatId;
  await call(c, 'POST', `/chats/${withC}/block`);
  assert.deepEqual(await listed(flock), { readMessageId: 0, deliveredMessageId: 0 });

  const [old, pal] = [await person('old', { v2: false }), await person('pal')];
  await befriend(old, pal);
  assert.equal('receipts' in (await call(old, 'GET', '/home')).body.conversations[0], false);
});

test('new accounts get different badges, and a name if they gave one', async () => {
  const people = [];
  for (let i = 0; i < 12; i += 1) people.push(await person('new'));
  const looks = await db.query<{ avatar_emoji: string; avatar_color: string }>('SELECT avatar_emoji, avatar_color FROM users WHERE id = ANY($1::int[])', [people.map((p) => p.id)]);
  assert.ok(new Set(looks.map((l) => `${l.avatar_emoji} ${l.avatar_color}`)).size > 3);
  const join = (username: string, displayName: unknown, ip: string) =>
    call(null, 'POST', '/auth/register', { username, password: 'piccione-123', acceptTerms: true, displayName }, { 'x-forwarded-for': ip });
  assert.equal((await join('named_one', '  Ada  Verdi ', '10.9.0.1')).body.user.displayName, 'Ada Verdi');
  assert.equal((await join('named_two', '   ', '10.9.0.2')).body.user.displayName, null);
  fails(await join('named_three', 'x'.repeat(100), '10.9.0.3'), 400, 'validation.invalid');
});

test('reactions: any single emoji, toggled or replaced', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { id } = await say(a, chatId, 'ciao');
  const react = (emoji: string) => call(b, 'POST', `/messages/${id}/reactions`, { emoji });
  for (const emoji of ['🐦‍⬛', '👨‍👩‍👧', '🇮🇹', '👍🏽', '❤️', '❤']) {
    const res = await react(emoji);
    assert.equal(res.status, 200, emoji);
  }
  // ❤ is ❤️ without its variation selector: the second one took the first back.
  assert.deepEqual((await call(a, 'GET', `/chats/${chatId}`)).body.messages.find((m: any) => m.id === id).reactions, []);
  for (const bad of ['abc', '', '👍👍', '1', '<b>', '👍a']) fails(await react(bad), 400, 'chat.reaction_invalid');
  await Promise.all(['👍', '🔥', '😂', '👍', '🎉'].map(react));
  const [{ n }] = await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM message_reactions WHERE message_id = $1', [id]);
  assert.ok(n <= 1);
});

test('polls: voting, single choice, closing', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const poll = { question: 'Dove?', options: ['Piazza', 'Tetto'], multiple: false };
  const sent = await call(a, 'POST', `/chats/${chatId}/messages`, { poll });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const { id } = sent.body.message;
  const vote = (options: number[]) => call(b, 'POST', `/messages/${id}/vote`, { options });
  fails(await vote([0, 1]), 400, 'poll.invalid_vote');
  fails(await vote([2]), 400, 'poll.invalid_vote');
  await vote([0]);
  const { body } = await vote([1]);
  assert.deepEqual(body.message.poll.options.map((o: any) => [o.votes, o.mine]), [[0, false], [1, true]]);
  assert.equal(body.message.poll.totalVoters, 1);
  const seen = (await call(a, 'GET', `/chats/${chatId}`)).body.messages.find((m: any) => m.id === id);
  assert.equal(seen.poll.options[1].mine, false);
  fails(await call(b, 'POST', `/messages/${id}/poll/close`), 403, 'chat.not_own_message');
  assert.equal((await call(a, 'POST', `/messages/${id}/poll/close`)).body.message.poll.closed, true);
  fails(await vote([0]), 409, 'poll.closed');
  const target = await befriend(a, await person('c'));
  fails(await call(a, 'POST', `/messages/${id}/forward`, { toChatId: target }), 400, 'chat.forward_unsupported');
  assert.equal((await call(a, 'POST', `/chats/${chatId}/messages`, { poll: { question: 'x', options: ['a', 'A'] } })).status, 400);
});

test('edit, delete, forward, bookmarks and search', async () => {
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const [ab, ac] = [await befriend(a, b), await befriend(a, c)];
  const { id } = await say(a, ab, 'il segreto del tetto');
  assert.equal((await call(a, 'PATCH', `/messages/${id}`, { content: 'il mistero del tetto' })).body.message.content, 'il mistero del tetto');
  const forward = await call(a, 'POST', `/messages/${id}/forward`, { toChatId: ac, clientId: 'forward-1' });
  assert.equal(forward.status, 201);
  assert.equal((await call(a, 'POST', `/messages/${id}/forward`, { toChatId: ac, clientId: 'forward-1' })).status, 200);
  fails(await call(b, 'POST', `/messages/${id}/forward`, { toChatId: ac }), 404, 'chat.not_found');
  await call(b, 'POST', `/messages/${id}/bookmark`);
  assert.equal((await call(b, 'GET', '/me/bookmarks')).body.items.length, 1);
  assert.equal((await call(b, 'GET', '/search/messages?q=mistero')).body.results.length, 1);
  assert.equal((await call(a, 'GET', '/search/messages?q=mistero')).body.results.length, 2);
  await call(b, 'POST', `/chats/${ab}/pin`, { messageId: id });
  assert.equal((await call(a, 'DELETE', `/messages/${id}`)).body.message.content, '');
  const state = (await call(b, 'GET', `/chats/${ab}`)).body;
  assert.equal(state.pinned, null);
  assert.equal((await call(b, 'GET', '/search/messages?q=mistero')).body.results.length, 0);
});

test('blocking closes the chat in both directions', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { id } = await say(a, chatId, 'ops');
  await call(b, 'POST', `/chats/${chatId}/block`);
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'ehi' }), 409, 'chat.blocked');
  fails(await call(a, 'POST', `/messages/${id}/reactions`, { emoji: '👍' }), 409, 'chat.blocked');
  assert.equal((await call(a, 'DELETE', `/messages/${id}`)).status, 200); // one's own words can always go
  await call(b, 'DELETE', `/chats/${chatId}/block`);
  await say(a, chatId, 'pace?');
});

test('settings are private; mute and archive leave the total unread alone', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const [sa, sb] = [await connect(a), await connect(b)];
  await say(b, chatId, 'ehi');
  const base = (await call(a, 'GET', '/home')).body.totalUnread;
  assert.ok(base > 0);
  const muted = await call(a, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: '2099-01-01T00:00:00.000Z', pinned: true });
  assert.deepEqual(muted.body.settings, { mutedUntil: '2099-01-01T00:00:00.000Z', archived: false, pinned: true, markedUnread: false });
  await sa.waitFor((e) => e.type === 'chat:settings');
  const home = (await call(a, 'GET', '/home')).body;
  assert.equal(home.totalUnread, 0);
  assert.ok(home.conversations[0].unread > 0);
  assert.equal((await call(a, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: 'boh' })).status, 400);
  assert.equal((await call(a, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: null })).body.settings.pinned, true);
  await settle();
  assert.ok(!sb.events.some((e) => e.type === 'chat:settings'));
});

test('presence reaches people sharing a chat, and hides with show_last_seen', async () => {
  const [a, b, stranger] = [await person('a'), await person('b'), await person('s')];
  await befriend(a, b);
  for (const who of [a, b]) await call(who, 'PATCH', '/me', { showLastSeen: true }); // off by default since v1
  const [sa, ss] = [await connect(a), await connect(stranger)];
  const sb = await connect(b);
  assert.equal((await sa.waitFor((e) => e.type === 'presence' && e.userId === b.id)).online, true);
  assert.equal((await call(a, 'GET', '/home')).body.conversations[0].partner.online, true);
  await call(b, 'PATCH', '/me', { showLastSeen: false });
  const hidden = await sa.waitFor((e) => e.type === 'presence' && e.userId === b.id && !e.online);
  assert.equal(hidden.lastSeenAt, null);
  assert.ok(!(await call(a, 'GET', '/home')).body.conversations[0].partner.online);
  await sb.close();
  await settle();
  assert.ok(!ss.events.some((e) => e.type === 'presence' && e.userId === b.id));
});

test('secret chats stay out of home, search, export and the normal message routes', async () => {
  const [a, b] = [await person('a'), await person('b')];
  await befriend(a, b);
  const [{ id: secretId }] = await db.query<{ id: number }>(
    `INSERT INTO chats (kind, user_a_id, user_b_id, status, requested_by) VALUES ('secret', $1, $2, 'accepted', $1) RETURNING id`, [a.id, b.id]);
  await db.exec(`INSERT INTO chat_members (chat_id, user_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`, [secretId, a.id, b.id]);
  const [{ id: messageId }] = await db.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, content) VALUES ($1, $2, 'user', 'sigillato') RETURNING id`, [secretId, b.id]);
  const home = (await call(a, 'GET', '/home')).body;
  assert.ok(!home.conversations.some((c: any) => c.chatId === secretId || c.id === secretId));
  assert.equal(home.conversations.length, 1);
  assert.equal((await call(a, 'GET', '/search/messages?q=sigillato')).body.results.length, 0);
  for (const [method, route, body] of [
    ['GET', `/chats/${secretId}`], ['GET', `/chats/${secretId}/messages`], ['POST', `/chats/${secretId}/messages`, { content: 'x' }],
    ['GET', `/chats/${secretId}/search?q=sig`], ['POST', `/chats/${secretId}/read`, {}], ['GET', `/chats/${secretId}/media`],
  ] as Array<[string, string, object?]>) fails(await call(a, method, route, body), 404, 'chat.not_found');
  fails(await call(a, 'POST', `/messages/${messageId}/bookmark`), 404, 'chat.message_not_found');
  await db.exec('INSERT INTO message_bookmarks (user_id, message_id) VALUES ($1, $2)', [a.id, messageId]);
  assert.equal((await call(a, 'GET', '/me/bookmarks')).body.items.length, 0);
  for (const who of [a, b]) assert.ok(!JSON.stringify((await call(who, 'GET', '/me/export')).body).includes('sigillato'));
});

test('blocking somebody closes the secret chats with them', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const key = Buffer.alloc(32, 9).toString('base64');
  const secret = await call(a, 'POST', '/secret', { username: b.name, publicKey: key });
  assert.ok(secret.status < 300, JSON.stringify(secret.body));
  await call(b, 'POST', `/chats/${chatId}/block`);
  const open = (await call(a, 'GET', '/secret')).body.chats.filter((c: any) => c.status !== 'closed');
  assert.deepEqual(open, []);
});

test('an old app sees direct chats, no groups, and words instead of photos and polls', async () => {
  const [a, old] = [await person('a'), await person('old', { v2: false })];
  const direct = await befriend(a, old);
  const { body: { chatId: groupId } } = await call(a, 'POST', '/chats/group', { title: 'Nuovi', usernames: [old.name] });
  const so = await connect(old);
  await say(a, groupId, 'nel gruppo');
  await call(a, 'POST', `/chats/${direct}/messages`, { poll: { question: 'Dove?', options: ['qui', 'là'] } });
  const photo = await t.upload(a, 'image', PNG, 'p.png');
  await call(a, 'POST', `/chats/${direct}/messages`, { mediaId: photo.body.media.mediaId, content: 'guarda' });

  const home = (await call(old, 'GET', '/home')).body;
  assert.equal(home.conversations.length, 1);
  assert.ok(home.conversations.every((c: any) => c.partner));
  fails(await call(old, 'GET', `/chats/${groupId}`), 404, 'chat.not_found');
  const contents = texts(await call(old, 'GET', `/chats/${direct}`));
  assert.match(contents.at(-2), /Dove\?/);
  assert.match(contents.at(-1), /📷 .*guarda/s);
  await so.waitFor((e) => e.type === 'message:new' && /guarda/.test(e.message.content));
  assert.ok(!so.events.some((e) => e.chatId === groupId || e.message?.chatId === groupId));
  assert.ok(!so.events.some((e) => ['presence', 'chat:delivered', 'chat:members', 'chat:settings'].includes(e.type)));
  assert.equal((await call(old, 'GET', '/search/messages?q=gruppo')).body.results.length, 0);
});

test('disappearing messages take their photo with them', async () => {
  const { runExpiryTick } = await import('../src/pigeon-service');
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { body: { media } } = await t.upload(a, 'image', PNG, 'p.png');
  await call(a, 'POST', `/chats/${chatId}/disappearing`, { seconds: 86400 });
  const { body: { message } } = await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId });
  assert.ok(message.expiresAt);
  await db.exec("UPDATE messages SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [message.id]);
  const socket = await connect(b);
  await runExpiryTick();
  await socket.waitFor((e) => e.type === 'message:removed');
  assert.equal((await db.query('SELECT 1 FROM media WHERE id = $1', [media.mediaId])).length, 0);
  assert.equal((await t.raw(null, 'GET', media.url)).status, 404);
});

test('signing out devices and deleting the account close their sockets', { timeout: 15_000 }, async () => {
  const phone = await person('p');
  const login = async () => {
    const res = await call(null, 'POST', '/auth/login', { identifier: phone.name, username: phone.name, password: 'piccione-123' });
    return { ...phone, token: res.body.accessToken };
  };
  const [tablet, laptop] = [await login(), await login()];
  const [onPhone, onTablet, onLaptop] = [await connect(phone), await connect(tablet), await connect(laptop)];
  const { sessions } = (await call(tablet, 'GET', '/me/sessions')).body;
  await call(phone, 'DELETE', `/me/sessions/${sessions.find((s: any) => s.current).id}`);
  await onTablet.closed;
  assert.ok(onPhone.isOpen() && onLaptop.isOpen());
  await call(phone, 'POST', '/me/sessions/revoke-others');
  await onLaptop.closed;
  await settle();
  assert.ok(onPhone.isOpen());
  await assert.rejects(connect(laptop));
  assert.equal((await call(phone, 'DELETE', '/me', { password: 'piccione-123' })).status, 200);
  await onPhone.closed;
});

test('refresh: a lost answer can be asked again until a minute after the new tokens are used, on the same session', async () => {
  const who = await person('r');
  const login = async () => (await call(null, 'POST', '/auth/login', { identifier: who.name, username: who.name, password: 'piccione-123' })).body.refreshToken as string;
  const refresh = (refreshToken: string) => call(null, 'POST', '/auth/refresh', { refreshToken });
  const sessions = async () => (await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM refresh_tokens WHERE user_id = $1', [who.id]))[0].n;
  const age = (seconds: number) => db.exec('UPDATE refresh_tokens SET rotated_at = rotated_at - make_interval(secs => $1), last_used_at = last_used_at - make_interval(secs => $1) WHERE user_id = $2', [seconds, who.id]);
  const t0 = await login();
  const before = await sessions();

  // Lost response: the retry gets the same token, which works.
  const t1 = (await refresh(t0)).body.refreshToken;
  await age(40);
  const retry = await refresh(t0);
  assert.equal(retry.body.refreshToken, t1);
  assert.equal((await call({ ...who, token: retry.body.accessToken }, 'GET', '/home')).status, 200);
  // Retrying does not extend the window.
  await age(61);
  fails(await refresh(t0), 401, 'auth.session_expired');
  // A replay after the window does not hurt the real owner.
  const t2 = (await refresh(t1)).body.refreshToken;
  assert.notEqual(t2, t1);
  // Only the immediately previous token counts, even within the minute.
  const t3 = (await refresh(t2)).body.refreshToken;
  fails(await refresh(t1), 401, 'auth.session_expired');

  // Parallel refreshes all end with the same, working token.
  const parallel = await Promise.all([refresh(t3), refresh(t3), refresh(t3), refresh(t3)]);
  assert.deepEqual(parallel.map((r) => r.status), [200, 200, 200, 200]);
  assert.equal(new Set(parallel.map((r) => r.body.refreshToken)).size, 1);
  assert.equal(await sessions(), before);
  const t4 = parallel[0].body.refreshToken;

  // A revoked session is over for the previous token too, and logging out with it works.
  assert.equal((await call(null, 'POST', '/auth/logout', { refreshToken: t3 })).status, 200);
  assert.equal(await sessions(), before - 1);
  for (const token of [t3, t4]) fails(await refresh(token), 401, 'auth.session_expired');
  const other = await login();
  await refresh(other);
  const latest = (await refresh(other)).body.refreshToken;
  await call(who, 'POST', '/me/sessions/revoke-others');
  // Ended on purpose: both tokens the device may hold say so, and it deletes its messages.
  for (const token of [other, latest]) fails(await refresh(token), 401, 'auth.session_revoked');
  // One that ran out does not.
  const old = await login();
  await db.exec("UPDATE refresh_tokens SET expires_at = NOW() - INTERVAL '1 day' WHERE user_id = $1", [who.id]);
  fails(await refresh(old), 401, 'auth.session_expired');
});

for (const online of [false, true]) {
  test(`the postcard errand is completed by sending one, sender ${online ? 'online' : 'offline'}`, async () => {
    const [ada, bo] = [await person('ada'), await person('bo')];
    const chatId = await befriend(ada, bo);
    await call(ada, 'POST', `/chats/${chatId}/pigeon`, { action: 'request' });
    assert.equal((await call(bo, 'POST', `/chats/${chatId}/pigeon`, { action: 'accept' })).status, 200);
    await db.exec(
      `INSERT INTO pigeon_errands (chat_id, day, kind, target) VALUES ($1, $2, 'send_postcard', 1)
       ON CONFLICT (chat_id, day) DO UPDATE SET kind = 'send_postcard', target = 1, progress = 0, completed_at = NULL`,
      [chatId, romeDay()],
    );
    const socket = online ? await connect(ada) : null;
    await say(ada, chatId, 'saluti', { postcard: { design: 'sea', flightSeconds: 600 } });
    if (socket) {
      const { progress } = await socket.waitFor((e) => e.type === 'pigeon:progress');
      assert.equal(progress.errand.completed, true);
      assert.ok(progress.awayUntil, 'the nest is empty at once');
    }
    await settle();
    const { progress } = (await call(ada, 'GET', `/chats/${chatId}/nest`)).body;
    assert.deepEqual(progress.errand, { kind: 'send_postcard', target: 1, progress: 1, completed: true });
    assert.equal(progress.xp, XP_REWARDS.errand);
  });
}
