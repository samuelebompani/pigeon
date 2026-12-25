import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toggleReaction, type OutboxEntry } from '../src/data/model';
import { Store, type Topic } from '../src/data/store';
import { chat, conversation, FRIEND, home, ME, message, range } from './helpers';

function setup() {
  const store = new Store();
  store.me = ME;
  const count = (topic: Topic) => {
    const counter = { n: 0 };
    store.subscribe(topic, () => { counter.n += 1; });
    return counter;
  };
  return { store, count, ids: () => store.getMessages(10).map((m) => m.id) };
}
const pending = (clientId: string, seq = 1): OutboxEntry => ({
  clientId, seq, chatId: 10, createdAt: new Date().toISOString(), content: clientId, sticker: null, mentions: [], replyTo: null,
  poll: null, postcard: null, attachment: null, state: 'sending', errorCode: null, attempts: 0,
});

test('one reaction re-renders one bubble, not the list', () => {
  const { store, count } = setup();
  store.applyChat(chat(range(1, 50)), 'server');
  const list = count('keys:10');
  const touched = count('message:10:m7');
  const other = count('message:10:m8');
  const before = store.getMessage(10, 'm8');
  const key = store.getMessageKeys(10)[6];
  store.replace(10, message(7, { content: 'edited' }));
  assert.equal(list.n, 0);
  assert.equal(other.n, 0);
  assert.equal(store.getMessage(10, 'm8'), before);
  assert.equal(store.getMessage(10, key)?.content, 'edited');
  assert.equal(touched.n, 1);
});

test('typing and presence do not touch messages or the home list', () => {
  const { store, count } = setup();
  store.applyHome(home([conversation(10), conversation(20)]));
  store.applyChat(chat(range(1, 3)), 'server');
  const counters = [count('home'), count('messages:10'), count('keys:10'), count('chat:10')];
  store.setTyping(10, 2, true, 1000);
  store.setPresence(2, { online: true, lastSeenAt: null });
  assert.deepEqual(store.getTyping(10), [2]);
  store.sweepTyping(8000);
  assert.deepEqual(store.getTyping(10), []);
  assert.deepEqual(counters.map((c) => c.n), [0, 0, 0, 0]);
});

test('a home refresh without changes keeps every row object', () => {
  const { store } = setup();
  store.applyHome(home([conversation(10), conversation(20)]));
  const rows = store.getHome().conversations;
  store.applyHome(home([conversation(10), conversation(20, { unread: 2 })]));
  const next = store.getHome();
  assert.equal(next.conversations.find((c) => c.chatId === 10), rows.find((c) => c.chatId === 10));
  assert.equal(next.totalUnread, 2);
});

test('pinned first, then by activity', () => {
  const { store } = setup();
  store.applyHome(home([conversation(1), conversation(2, { settings: { pinned: true } }), conversation(3)]));
  assert.deepEqual(store.getHome().conversations.map((c) => c.chatId), [2, 3, 1]);
});

test('sending to sent keeps the row key and never shows two bubbles', () => {
  for (const socketFirst of [false, true]) {
    const { store } = setup();
    store.applyChat(chat(range(1, 2)), 'server');
    store.setPending(10, [pending('x')]);
    const key = store.getMessageKeys(10)[2];
    assert.equal(store.getDelivery(10, store.getMessage(10, key)!), 'sending');
    const real = message(3, { userId: 1, clientId: 'x', content: 'x' });
    if (socketFirst) store.upsert(10, [real]);
    store.confirmSent(10, 'x', real, []);
    if (!socketFirst) store.upsert(10, [{ ...real, clientId: null }]);
    assert.equal(store.getMessages(10).length, 3);
    assert.equal(store.getMessageKeys(10)[2], key);
    assert.equal(store.getDelivery(10, store.getMessage(10, key)!), 'sent');
  }
});

test('ticks: sent, delivered, read; in a group only when everybody has it', () => {
  const { store } = setup();
  store.applyChat(chat([message(5, { userId: 1 })]), 'server');
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'sent');
  store.markReceipt(10, 2, 'delivered', 5);
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'delivered');
  store.markReceipt(10, 2, 'read', 5);
  store.markReceipt(10, 2, 'read', 3); // late and older: ignored
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'read');

  const group = setup().store;
  const member = (u: object, read: number) => ({ user: u, role: 'member', readMessageId: read, deliveredMessageId: read });
  group.applyChat(chat([message(5, { userId: 1 })], {
    kind: 'group', partner: null, group: { title: 'g' }, members: [member(ME, 5), member(FRIEND, 5), member({ ...FRIEND, id: 3 }, 0)],
  }), 'server');
  assert.equal(group.getDelivery(10, { id: 5, pending: null }), 'sent');
  group.markReceipt(10, 3, 'read', 5);
  assert.equal(group.getDelivery(10, { id: 5, pending: null }), 'read');
  assert.deepEqual(group.getReaders(10, 5).sort(), [1, 2, 3]);
});

test('the list shows the right ticks for a chat that was never opened', () => {
  const { store, count } = setup();
  const last = message(5, { userId: 1 });
  store.applyHome(home([conversation(10, { partner: FRIEND, lastMessage: last, receipts: { readMessageId: 0, deliveredMessageId: 5 } })]));
  const ticks = count('receipts:10');
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'delivered');
  store.markReceipt(10, 99, 'read', 5); // somebody else, or my other device
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'delivered');
  store.markReceipt(10, FRIEND.id, 'read', 5);
  assert.equal(ticks.n, 1);
  assert.equal(store.getDelivery(10, { id: 5, pending: null }), 'read');
  assert.equal(store.getDelivery(10, { id: 6, pending: null }), 'sent');
});

test('a new page joins older history, reports a hole, and drops what was deleted', () => {
  const { store, ids } = setup();
  store.applyChat(chat(range(1, 60), { hasMore: false }), 'cache');
  assert.equal(store.applyChat(chat(range(50, 70), { hasMore: true }), 'server').gapAfter, null);
  assert.deepEqual([ids()[0], ids().length], [1, 70]);

  store.setOnline(true);
  store.setOnline(false);
  store.beginLoad(10);
  assert.equal(store.applyChat(chat(range(200, 249), { hasMore: true }), 'server').gapAfter, 70);
  store.trimBefore(10, 200);
  assert.deepEqual([ids()[0], store.getChat(10).hasMore], [200, true]);

  store.beginLoad(10);
  store.applyChat(chat(range(200, 249).filter((m) => m.id !== 210), { hasMore: true }), 'server');
  assert.ok(!ids().includes(210));
});

test('a message that arrives while the page is loading is not lost', () => {
  const { store, ids } = setup();
  store.beginLoad(10);
  store.upsert(10, [message(6)]);
  store.applyChat(chat(range(1, 5)), 'server');
  assert.deepEqual(ids(), [1, 2, 3, 4, 5, 6]);
});

test('disappearing messages go away on time', () => {
  const { store, ids } = setup();
  const soon = Date.now() + 1000;
  store.applyChat(chat([message(1), message(2, { expiresAt: new Date(soon).toISOString() })]), 'server');
  store.sweepExpired(soon - 1);
  assert.deepEqual(ids(), [1, 2]);
  store.sweepExpired(soon + 1);
  assert.deepEqual(ids(), [1]);
});

test('snapshots of unknown things are stable, as useSyncExternalStore requires', () => {
  const { store } = setup();
  for (const read of [() => store.getMessages(99), () => store.getChat(99), () => store.getTyping(99), () => store.getDraft(99),
    () => store.getPresence(99), () => store.getMessageKeys(99), () => store.getHome()]) assert.equal(read(), read());
});

test('a quote follows its original when that is edited, deleted or removed', () => {
  const { store, count } = setup();
  const quote = (id: number) => ({ id, userId: 2, content: `m${id}`, sticker: null, voice: false, deleted: false, mediaKind: null, authorKind: 'user' as const, authorName: 'Leo' });
  store.applyChat(chat([message(1), message(2), message(3, { replyTo: quote(1) }), message(4, { replyTo: quote(2) })]), 'server');
  const other = store.getMessage(10, 'm4');
  const answer = count('message:10:m3');
  store.replace(10, message(1, { content: 'alle nove' }));
  assert.equal(store.getMessage(10, 'm3')?.replyTo?.content, 'alle nove');
  assert.equal(store.getMessage(10, 'm3')?.replyTo?.authorName, 'Leo');
  assert.equal(answer.n, 1);
  assert.equal(store.getMessage(10, 'm4'), other);
  store.replace(10, message(1, { content: '', deletedAt: new Date().toISOString() }));
  assert.equal(store.getMessage(10, 'm3')?.replyTo?.deleted, true);
  store.removeMessage(10, 2);
  assert.deepEqual([store.getMessage(10, 'm4')?.replyTo?.deleted, store.getMessage(10, 'm4')?.replyTo?.content], [true, '']);
});

test('my reaction moves at once, with its owner', () => {
  const base = [{ emoji: '🔥', count: 2, mine: true, userIds: [2, 1] }, { emoji: '👍', count: 1, mine: false, userIds: [3] }];
  assert.deepEqual(toggleReaction(base, '👍', 1), [{ emoji: '🔥', count: 1, mine: false, userIds: [2] }, { emoji: '👍', count: 2, mine: true, userIds: [3, 1] }]);
  assert.deepEqual(toggleReaction(base, '🔥', 1)[0], { emoji: '🔥', count: 1, mine: false, userIds: [2] });
  assert.deepEqual(toggleReaction([], '🎉', 1), [{ emoji: '🎉', count: 1, mine: true, userIds: [1] }]);
  // An older server never said who: nothing is made up.
  assert.equal(toggleReaction([{ emoji: '🔥', count: 1, mine: false }], '🔥', 1)[0].userIds, undefined);
});
