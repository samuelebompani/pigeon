// Groups: roles, invites, history limits, ownership, account deletion.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { boot, fails, files, PNG, settle } from './harness';

const t = await boot('groups_test');
const { call, say, person, befriend, group, connect, db } = t;
after(t.close);

const members = async (who: any, chatId: number) => (await call(who, 'GET', `/chats/${chatId}/members`)).body.members;
const roleOf = async (who: any, chatId: number, id: number) => (await members(who, chatId)).find((m: any) => m.user.id === id)?.role;

test('only contacts can be added, and never somebody who blocked you', async () => {
  const [owner, friend, stranger, blocker] = [await person('o'), await person('f'), await person('s'), await person('b')];
  await befriend(owner, friend);
  const chat = await befriend(owner, blocker);
  await call(blocker, 'POST', `/chats/${chat}/block`);
  for (const name of [stranger.name, blocker.name, 'nessuno_mai']) {
    fails(await call(owner, 'POST', '/chats/group', { title: 'G', usernames: [name] }), 403, 'group.not_contact');
  }
  fails(await call(owner, 'POST', '/chats/group', { title: '  ', usernames: [friend.name] }), 400, 'group.title_invalid');
  const { body: { chatId } } = await call(owner, 'POST', '/chats/group', { title: 'G', usernames: [friend.name] });
  fails(await call(owner, 'POST', `/chats/${chatId}/members`, { usernames: [blocker.name] }), 403, 'group.not_contact');
});

test('plain members cannot do admin work, outsiders cannot do anything', async () => {
  const [owner, m1, m2, out] = [await person('o'), await person('m'), await person('n'), await person('x')];
  const chatId = await group(owner, [m1, m2]);
  await befriend(m1, out);
  const adminWork: Array<[string, string, object?]> = [
    ['PATCH', `/chats/${chatId}/group`, { title: 'Mio' }], ['POST', `/chats/${chatId}/members`, { usernames: [out.name] }],
    ['POST', `/chats/${chatId}/invite/reset`], ['DELETE', `/chats/${chatId}/members/${m2.id}`], ['POST', `/chats/${chatId}/disappearing`, { seconds: 86400 }],
  ];
  for (const [method, route, body] of adminWork) {
    fails(await call(m1, method, route, body), 403, 'group.admin_required');
    fails(await call(out, method, route, body), 404, 'chat.not_found');
  }
  fails(await call(m1, 'PATCH', `/chats/${chatId}/members/${m1.id}`, { role: 'owner' }), 403, 'group.owner_required');
  fails(await call(out, 'GET', `/chats/${chatId}/members`), 404, 'chat.not_found');
  fails(await call(out, 'POST', `/chats/${chatId}/messages`, { content: 'x' }), 404, 'chat.not_found');
  assert.equal((await call(m1, 'GET', `/chats/${chatId}`)).body.group.inviteCode, null);
  assert.ok((await call(owner, 'GET', `/chats/${chatId}`)).body.group.inviteCode);
  fails(await call(owner, 'POST', `/chats/${chatId}/block`), 400, 'chat.direct_only');
  // Admin routes on a 1:1 chat make no sense.
  const [{ id: direct }] = await db.query<{ id: number }>("SELECT id FROM chats WHERE kind = 'direct' AND user_a_id = $1 LIMIT 1", [owner.id]);
  fails(await call(owner, 'PATCH', `/chats/${direct}/group`, { title: 'x' }), 400, 'group.only');
  fails(await call(owner, 'DELETE', `/chats/${direct}/members/${m1.id}`), 400, 'group.only');
});

test('admins manage members but not each other; the owner can hand over', async () => {
  const [owner, admin, admin2, plain] = [await person('o'), await person('a'), await person('b'), await person('p')];
  const chatId = await group(owner, [admin, admin2, plain]);
  for (const who of [admin, admin2]) await call(owner, 'PATCH', `/chats/${chatId}/members/${who.id}`, { role: 'admin' });
  fails(await call(admin, 'DELETE', `/chats/${chatId}/members/${admin2.id}`), 403, 'group.owner_required');
  fails(await call(admin, 'DELETE', `/chats/${chatId}/members/${owner.id}`), 403, 'group.owner_required');
  fails(await call(admin, 'PATCH', `/chats/${chatId}/members/${plain.id}`, { role: 'admin' }), 403, 'group.owner_required');
  fails(await call(owner, 'PATCH', `/chats/${chatId}/members/${owner.id}`, { role: 'member' }), 400, 'group.owner_must_transfer');
  assert.equal((await call(admin, 'PATCH', `/chats/${chatId}/group`, { title: 'Nuovo', description: 'ciao' })).status, 200);
  assert.equal((await call(admin, 'DELETE', `/chats/${chatId}/members/${plain.id}`)).status, 200);
  await call(owner, 'PATCH', `/chats/${chatId}/members/${admin2.id}`, { role: 'owner' });
  assert.equal(await roleOf(owner, chatId, admin2.id), 'owner');
  assert.equal(await roleOf(owner, chatId, owner.id), 'admin');
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM chat_members WHERE chat_id = $1 AND role = 'owner'", [chatId]);
  assert.equal(n, 1);
});

test('a removed member loses everything at once, including files and the old link', async () => {
  const [owner, gone] = [await person('o'), await person('g')];
  const chatId = await group(owner, [gone]);
  const { body: { media } } = await t.upload(owner, 'image', PNG, 'p.png');
  const { body: { message } } = await call(owner, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId, content: 'gelato' });
  const url = (await call(gone, 'GET', `/chats/${chatId}`)).body.messages.find((m: any) => m.id === message.id).media.url;
  assert.equal((await t.raw(null, 'GET', url)).status, 200);
  await call(gone, 'POST', `/messages/${message.id}/bookmark`);
  const code = (await call(owner, 'GET', `/chats/${chatId}`)).body.group.inviteCode;
  const socket = await connect(gone);
  assert.equal((await call(owner, 'DELETE', `/chats/${chatId}/members/${gone.id}`)).status, 200);
  await socket.waitFor((e) => e.type === 'chat:removed');
  await say(owner, chatId, 'finalmente soli, gelato');
  await settle();
  assert.ok(!socket.events.some((e) => e.type === 'message:new'));
  fails(await call(gone, 'GET', `/chats/${chatId}`), 404, 'chat.not_found');
  fails(await call(gone, 'POST', `/chats/${chatId}/messages`, { content: 'x' }), 404, 'chat.not_found');
  fails(await call(gone, 'POST', `/messages/${message.id}/reactions`, { emoji: '👍' }), 404, 'chat.message_not_found');
  assert.equal((await t.raw(null, 'GET', url)).status, 404);
  assert.equal((await call(gone, 'GET', '/search/messages?q=gelato')).body.results.length, 0);
  assert.equal((await call(gone, 'GET', '/me/bookmarks')).body.items.length, 0);
  assert.ok(!(await call(gone, 'GET', '/home')).body.conversations.some((c: any) => c.kind === 'group'));
  fails(await call(gone, 'POST', `/invites/${code}/join`), 404, 'group.invite_invalid');
});

test('invites: preview, join, history stays private, reset', async () => {
  const [owner, guest] = [await person('o'), await person('g')];
  const chatId = await group(owner, [], 'Aperto');
  const before = await say(owner, chatId, 'prima del tuo arrivo');
  const code = (await call(owner, 'GET', `/chats/${chatId}`)).body.group.inviteCode;
  assert.deepEqual((await call(guest, 'GET', `/invites/${code}`)).body.invite,
    { title: 'Aperto', description: '', avatarUrl: null, memberCount: 1, alreadyMember: false, chatId: null });
  const joins = await Promise.all([1, 2, 3].map(() => call(guest, 'POST', `/invites/${code}/join`)));
  assert.ok(joins.every((r) => r.status === 200 && r.body.chatId === chatId));
  const state = (await call(guest, 'GET', `/chats/${chatId}`)).body;
  assert.equal(state.messages.filter((m: any) => m.system?.kind === 'member_joined').length, 1);
  assert.ok(!state.messages.some((m: any) => m.content.includes('prima')));
  assert.equal((await call(guest, 'GET', `/chats/${chatId}/search?q=prima`)).body.results.length, 0);
  fails(await call(guest, 'POST', `/chats/${chatId}/messages`, { content: 'r', replyToId: before.id }), 400, 'chat.reply_not_found');
  fails(await call(guest, 'POST', `/messages/${before.id}/bookmark`), 404, 'chat.message_not_found');
  fails(await call(guest, 'POST', `/chats/${chatId}/report`, { reason: 'spam', messageId: before.id }), 404, 'chat.message_not_found');
  assert.equal((await call(guest, 'POST', `/chats/${chatId}/report`, { reason: 'spam', userId: owner.id })).status, 200);
  // Somebody replying to an old message must not reveal it either.
  const reply = await say(owner, chatId, 'rispondo', { replyToId: before.id });
  const seen = (await call(guest, 'GET', `/chats/${chatId}/messages`)).body.messages.find((m: any) => m.id === reply.id);
  assert.ok(!JSON.stringify(seen).includes('prima'));
  await call(owner, 'POST', `/chats/${chatId}/invite/reset`);
  fails(await call(guest, 'GET', `/invites/${code}`), 404, 'group.invite_invalid');
});

test('a group never grows past 64, even with everybody joining at once', async () => {
  const owner = await person('o');
  const chatId = await group(owner, []);
  await db.exec(`INSERT INTO users (username, password_hash, terms_version) SELECT 'folla' || n, 'x', '1' FROM generate_series(1, 62) n`);
  await db.exec(`INSERT INTO chat_members (chat_id, user_id) SELECT $1, id FROM users WHERE username LIKE 'folla%'`, [chatId]);
  const code = (await call(owner, 'GET', `/chats/${chatId}`)).body.group.inviteCode;
  const late = [await person('l'), await person('l'), await person('l')];
  const results = await Promise.all(late.map((who) => call(who, 'POST', `/invites/${code}/join`)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
});

test('sending to 64 people costs a fixed number of queries', async () => {
  const [{ id: chatId, owner_id: ownerId }] = await db.query<{ id: number; owner_id: number }>(
    `SELECT c.id, cm.user_id AS owner_id FROM chats c JOIN chat_members cm ON cm.chat_id = c.id AND cm.role = 'owner'
      WHERE (SELECT COUNT(*) FROM chat_members x WHERE x.chat_id = c.id) = 64`);
  const events = await import('../src/events');
  const realtime = await import('../src/realtime');
  const { getChatRow } = await import('../src/chat-service');
  const ids = (await db.query<{ user_id: number }>('SELECT user_id FROM chat_members WHERE chat_id = $1', [chatId])).map((r) => r.user_id);
  const inboxes = ids.map((id) => {
    const got: string[] = [];
    const ws = { readyState: 1, OPEN: 1, bufferedAmount: 0, send: (data: string) => got.push(data), on: () => ws, once: () => ws, close: () => undefined, terminate: () => undefined };
    realtime.addConnection(ws as never, id, null, { v2: true, locale: 'it' });
    return got;
  });
  const [{ id: messageId }] = await db.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, content) VALUES ($1, $2, 'user', 'a tutti') RETURNING id`, [chatId, ownerId]);
  const chat = await getChatRow(chatId);
  const original = db.pool.query;
  let queries = 0;
  db.pool.query = function counted(this: unknown, ...args: never[]) { queries += 1; return (original as any).apply(db.pool, args); } as never;
  try {
    await events.emitMessageNew(chat as never, messageId);
  } finally {
    db.pool.query = original;
  }
  assert.ok(queries > 0 && queries <= 6, `${queries} queries`);
  assert.ok(inboxes.every((got) => got.some((data) => data.includes('a tutti'))));
});

test('home and message pages cost the same with 2 chats or 12', async () => {
  const me = await person('me');
  const count = async (route: string) => {
    await settle(400); // background work of the previous sends must not be counted
    const original = db.pool.query;
    let queries = 0;
    db.pool.query = function counted(...args: never[]) { queries += 1; return (original as any).apply(db.pool, args); } as never;
    try { assert.equal((await call(me, 'GET', route)).status, 200); } finally { db.pool.query = original; }
    return queries;
  };
  let chatId = 0;
  for (let i = 0; i < 2; i += 1) chatId = await befriend(me, await person('amico'));
  const [homeFew, pageFew] = [await count('/home'), await count(`/chats/${chatId}/messages`)];
  for (let i = 0; i < 10; i += 1) await befriend(me, await person('amico'));
  for (let i = 0; i < 5; i += 1) await say(me, chatId, `m${i}`);
  assert.equal(await count('/home'), homeFew);
  assert.equal(await count(`/chats/${chatId}/messages`), pageFew);
  assert.equal((await call(me, 'GET', '/home')).body.conversations.length, 12);
});

test('mentions only name members; group messages carry their author', async () => {
  const [owner, m1, out] = [await person('o'), await person('m'), await person('x')];
  const chatId = await group(owner, [m1]);
  const message = await say(owner, chatId, `@${m1.name} vieni`, { mentions: [m1.id, out.id, owner.id] });
  assert.deepEqual(message.mentions, [m1.id]);
  assert.equal(message.author.id, owner.id);
  const poll = await call(m1, 'POST', `/chats/${chatId}/messages`, { poll: { question: 'Ora?', options: ['si', 'no'] } });
  assert.equal((await call(owner, 'POST', `/messages/${poll.body.message.id}/poll/close`)).status, 200); // admins may close it
});

test('messages and removals at the same moment do not deadlock', async () => {
  const [owner, m1, m2] = [await person('o'), await person('m'), await person('n')];
  const chatId = await group(owner, [m1, m2]);
  const results = await Promise.all([
    ...[1, 2, 3, 4, 5].map((n) => call(m1, 'POST', `/chats/${chatId}/messages`, { content: `m${n}` })),
    call(owner, 'DELETE', `/chats/${chatId}/members/${m1.id}`),
    ...[1, 2, 3, 4, 5].map((n) => call(m2, 'POST', `/chats/${chatId}/messages`, { content: `n${n}` })),
    call(m2, 'DELETE', `/chats/${chatId}/members/${m2.id}`),
  ]);
  assert.ok(results.every((r) => [200, 201, 404].includes(r.status)), JSON.stringify(results.map((r) => [r.status, r.body?.error])));
});

test('when the owner leaves, the oldest admin takes over', async () => {
  const [owner, first, admin] = [await person('o'), await person('f'), await person('a')];
  const chatId = await group(owner, [first, admin]);
  await call(owner, 'PATCH', `/chats/${chatId}/members/${admin.id}`, { role: 'admin' });
  assert.equal((await call(owner, 'DELETE', `/chats/${chatId}/members/${owner.id}`)).status, 200);
  assert.equal(await roleOf(first, chatId, admin.id), 'owner');
  fails(await call(owner, 'GET', `/chats/${chatId}`), 404, 'chat.not_found');
});

test('deleting an account hands over the group, keeps its pigeon, removes messages and files', async () => {
  const [owner, heir] = [await person('o'), await person('h')];
  const chatId = await group(owner, [heir]);
  const other = await befriend(heir, await person('z'));
  await db.exec(`INSERT INTO pigeons (chat_id, status, requested_by, name, personality) VALUES ($1, 'active', $2, 'Gino', 'lazy')`, [chatId, owner.id]);
  const before = await files(t.uploads);
  const mine = (await t.upload(owner, 'image', PNG, 'mia.png')).body.media;
  const shared = (await t.upload(owner, 'image', PNG, 'inoltrata.png')).body.media;
  await call(owner, 'POST', `/chats/${chatId}/messages`, { mediaId: mine.mediaId, content: 'parole mie' });
  const { body: { message } } = await call(owner, 'POST', `/chats/${chatId}/messages`, { mediaId: shared.mediaId });
  const forwarded = await call(heir, 'POST', `/messages/${message.id}/forward`, { toChatId: other });
  assert.equal(forwarded.status, 201);

  const deleted = await call(owner, 'DELETE', '/me', { password: 'piccione-123' });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  const state = (await call(heir, 'GET', `/chats/${chatId}`)).body;
  assert.equal(state.group.myRole, 'owner');
  assert.ok(!JSON.stringify(state.messages).includes('parole mie'));
  assert.ok(!JSON.stringify(state.messages).includes(owner.name));
  assert.equal((await db.query('SELECT 1 FROM pigeons WHERE chat_id = $1', [chatId])).length, 1);
  // The forwarded photo now belongs to a message of the heir, so it stays; the other is gone.
  assert.equal((await files(t.uploads)).length, before.length + 1);
  const url = (await call(heir, 'GET', `/chats/${other}`)).body.messages.at(-1).media.url;
  assert.equal((await t.raw(null, 'GET', url)).status, 200);
});
