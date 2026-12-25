import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { MessageV2 } from '@pigeon/shared';
import { ApiRequestError, type Api } from '../src/data/http';
import { memoryDb } from '../src/data/local-db';
import { Store } from '../src/data/store';
import { Sync } from '../src/data/sync';
import { chat, conversation, home, ME, message, noFiles, range, tick, until, user } from './helpers';

const running: Sync[] = [];
afterEach(async () => { for (const s of running.splice(0)) await s.stop(false); });

/** One device talking to one chat (id 10) on a fake server. */
type Options = { readable?: boolean; mark?: { set: boolean } };
function device(data = new Map<string, unknown>(), { readable = true, mark }: Options = {}) {
  const srv = { online: true, messages: range(1, 5), calls: [] as string[], vaultCleared: 0, wipeOrder: [] as string[], focus: null as number | null, lose: 0, delay: 0, late: null as MessageV2 | null };
  const request = async (path: string, opts: { method?: string; body?: Record<string, unknown> } = {}) => {
    srv.calls.push(`${opts.method ?? 'GET'} ${path}`);
    await tick(srv.delay || 1);
    if (srv.lose > 0 && !opts.method) { srv.lose -= 1; throw new ApiRequestError('common.timeout', '', 0); }
    if (!srv.online) throw new ApiRequestError('common.network', '', 0);
    const last = srv.messages.at(-1);
    if (path === '/api/home') return home([conversation(10, { lastMessage: last ?? null })]);
    if (path === '/api/chats/10') {
      const page = chat(srv.messages.slice(-50), { hasMore: srv.messages.length > 50 });
      if (srv.late) srv.messages.push(srv.late);
      srv.late = null;
      return page;
    }
    const query = /messages\?(after|before)=(\d+)/.exec(path);
    if (query) {
      const id = Number(query[2]);
      const all = query[1] === 'after' ? srv.messages.filter((m) => m.id > id) : srv.messages.filter((m) => m.id < id).slice(-50);
      const messages = query[1] === 'after' ? all.slice(0, 200) : all;
      return { messages, hasMore: query[1] === 'after' ? all.length > 200 : Boolean(messages[0] && srv.messages[0].id < messages[0].id) };
    }
    if (path === '/api/chats/10/messages') {
      const known = srv.messages.find((m) => m.clientId === opts.body?.clientId);
      const made = known ?? message((last?.id ?? 0) + 1, { userId: 1, content: String(opts.body?.content), clientId: String(opts.body?.clientId) });
      if (!known) srv.messages.push(made);
      return { message: made };
    }
    return {};
  };
  const store = new Store();
  const sync = new Sync({
    api: { request, upload: async () => ({ media: { id: 1 } }) } as unknown as Api,
    db: readable ? memoryDb(data) : { ...memoryDb(data), read: async () => ({ read: false, value: null }) }, ownerRetryMs: 1,
    ...(mark ? { wipe: { begin: async () => { mark.set = true; }, pending: async () => mark.set, done: async () => { mark.set = false; } } } : {}),
    files: noFiles, store, realtime: { getActiveFocus: () => srv.focus },
    beforeWipe: async () => { srv.wipeOrder.push('secret'); },
    vault: { clear: async () => { srv.vaultCleared += 1; srv.wipeOrder.push('vault'); } }, buildForm: async () => new FormData(), saveDelayMs: 1, retryMs: 2,
  });
  running.push(sync);
  const push = (m: MessageV2) => {
    srv.messages.push(m);
    sync.handle({ type: 'message:new', chatId: 10, message: m } as never);
  };
  return { srv, store, sync, data, push, ids: () => store.getMessages(10).map((m) => m.id) };
}

async function opened(data?: Map<string, unknown>, options?: Options) {
  const d = device(data, options);
  await d.sync.start(ME);
  d.sync.handle({ type: 'ws:connected' });
  const close = d.sync.openChat(10);
  await until(() => d.store.getChat(10).synced && d.store.getHome().loaded, 'loaded');
  await tick(20);
  return { ...d, close };
}

test('home, last 100 messages and drafts open instantly offline after a restart', async () => {
  const first = device();
  first.srv.messages = range(1, 130);
  await first.sync.start(ME);
  first.sync.handle({ type: 'ws:connected' });
  first.sync.openChat(10);
  await until(() => first.store.getChat(10).synced, 'loaded');
  await first.sync.loadOlder(10);
  await first.sync.loadOlder(10);
  assert.equal(first.ids().length, 130);
  first.sync.setDraft(10, { text: 'coo', replyToId: null });
  await tick(20);
  await first.sync.flush();
  await first.sync.stop(false);

  const second = device(first.data);
  second.srv.online = false;
  await second.sync.start(ME);
  second.sync.openChat(10);
  await until(() => second.ids().length > 0, 'cached messages');
  assert.equal(second.ids().length, 100);
  assert.equal(second.ids().at(-1), 130);
  assert.equal(second.store.getChat(10).hasMore, true);
  assert.equal(second.store.getHome().conversations.length, 1);
  assert.equal(second.store.getDraft(10).text, 'coo');
});

test('coming back after a long absence fills the hole', async () => {
  const d = await opened();
  d.sync.handle({ type: 'ws:disconnected' });
  d.srv.messages.push(...range(6, 160));
  d.sync.handle({ type: 'ws:connected' });
  await until(() => d.ids().length === 160, 'caught up');
  assert.deepEqual(d.ids(), range(1, 160).map((m) => m.id));
});

test('a message deleted far back while we were away disappears from the cached history', async () => {
  const d = device();
  d.srv.messages = range(1, 90);
  await d.sync.start(ME);
  d.sync.handle({ type: 'ws:connected' });
  d.sync.openChat(10);
  await until(() => d.store.getChat(10).synced, 'loaded');
  await d.sync.loadOlder(10);
  assert.equal(d.ids().length, 90);
  d.sync.handle({ type: 'ws:disconnected' });
  d.srv.messages = d.srv.messages.filter((m) => m.id !== 20);
  d.sync.handle({ type: 'ws:connected' });
  await until(() => !d.ids().includes(20), 'gone');
  assert.equal(d.ids().length, 89);
  assert.equal(d.store.getChat(10).hasMore, false);
});

test('messages arriving during the catch-up are neither lost nor doubled', async () => {
  const d = await opened();
  d.sync.handle({ type: 'ws:disconnected' });
  d.srv.messages.push(...range(6, 120));
  d.srv.delay = 15;
  d.sync.handle({ type: 'ws:connected' });
  await tick(5);
  d.push(message(121));
  await tick(20);
  d.push(message(122));
  await until(() => d.ids().length === 122, 'complete');
  assert.deepEqual(d.ids(), range(1, 122).map((m) => m.id));
});

test('sending offline shows the message and delivers it once when back', async () => {
  const d = await opened();
  d.sync.handle({ type: 'ws:disconnected' });
  d.srv.online = false;
  d.sync.send(10, { content: 'hello' });
  assert.equal(d.store.getMessages(10).at(-1)?.pending?.state, 'sending');
  await tick(20);
  d.srv.online = true;
  d.sync.handle({ type: 'ws:connected' });
  await until(() => d.store.getMessages(10).at(-1)?.pending === null, 'sent');
  await tick(20);
  assert.equal(d.srv.messages.filter((m) => m.content === 'hello').length, 1);
  assert.equal(d.store.getMessages(10).filter((m) => m.content === 'hello').length, 1);
});

test('unread counts, own messages and the chat being watched', async () => {
  const d = await opened();
  const unread = () => d.store.getConversation(10)?.unread;
  d.push(message(6));
  assert.equal(unread(), 1);
  d.sync.handle({ type: 'message:new', chatId: 10, message: message(6) } as never); // the same event twice
  assert.equal(unread(), 1);
  d.push(message(7, { userId: 1 }));
  assert.equal(unread(), 1);
  d.sync.markRead(10);
  assert.equal(unread(), 0);
  d.srv.focus = 10;
  d.push(message(8));
  assert.equal(unread(), 0);
});

test('markRead asks the server once per new message', async () => {
  const d = await opened();
  d.sync.markRead(10);
  d.sync.markRead(10);
  await tick(5);
  assert.equal(d.srv.calls.filter((c) => c === 'POST /api/chats/10/read').length, 1);
});

test('logout wipes cache, outbox and keys; a quick login keeps the new data', async () => {
  const d = await opened();
  d.srv.online = false;
  d.sync.send(10, { content: 'secret' });
  await tick(20);
  assert.ok(d.data.size > 0);
  const leaving = d.sync.stop(true);
  d.srv.online = true;
  const entering = d.sync.start(user(3));
  await Promise.all([leaving, entering]);
  await tick(20);
  await d.sync.flush();
  assert.ok(d.srv.vaultCleared >= 1);
  assert.deepEqual(d.srv.wipeOrder.slice(-2), ['secret', 'vault']);
  assert.equal(d.data.get('owner'), 3);
  assert.ok(![...d.data.keys()].some((k) => k.startsWith('outbox:')));
  assert.ok(!JSON.stringify([...d.data]).includes('secret'));
  assert.equal(d.store.getHome().loaded, true);
});

test('another account on the same device never sees the old cache', async () => {
  const first = await opened();
  await first.sync.flush();
  await first.sync.stop(false);
  const second = device(first.data);
  second.srv.online = false;
  await second.sync.start(user(9));
  await tick(20);
  assert.equal(second.store.getHome().conversations.length, 0);
});

test('being removed from a chat takes it off screen and disk', async () => {
  const d = await opened();
  await d.sync.flush();
  assert.ok(d.data.has('chat:10'));
  d.sync.handle({ type: 'chat:removed', chatId: 10 } as never);
  await tick(5);
  assert.equal(d.data.has('chat:10'), false);
  assert.deepEqual(d.ids(), []);
  assert.ok(d.store.getChat(10).error);
});

test('a disk that cannot be read is left alone, and shows and sends nothing of it', async () => {
  const first = await opened();
  first.srv.online = false;
  first.sync.send(10, { content: 'waiting' });
  first.sync.setDraft(10, { text: 'coo', replyToId: null });
  await tick(20);
  await first.sync.stop(false);
  const before = JSON.stringify([...first.data]);

  // Nobody knows whose data this is: it could be another account's.
  const blind = device(first.data, { readable: false });
  blind.srv.online = false;
  blind.sync.setDraft(10, { text: 'mine', replyToId: null });
  assert.equal(await blind.sync.start(user(9)), false);
  await tick(20);
  assert.equal(blind.store.getHome().conversations.length, 0);
  assert.deepEqual(blind.ids(), []);
  blind.srv.online = true;
  blind.sync.handle({ type: 'ws:connected' });
  await tick(30);
  await blind.sync.flush();
  assert.ok(!blind.srv.calls.includes('POST /api/chats/10/messages'));
  await blind.sync.stop(false);
  assert.equal(JSON.stringify([...first.data]), before);
  assert.deepEqual(blind.srv.wipeOrder, []);
});

test('after an expired session nothing is visible, and the same account finds everything again', async () => {
  const d = await opened();
  d.srv.online = false;
  d.sync.send(10, { content: 'unsent' });
  await tick(20);
  d.sync.setDraft(10, { text: 'half a', replyToId: null });
  await d.sync.stop(false);
  assert.deepEqual([d.store.getHome().conversations.length, d.ids(), d.store.getDraft(10).text], [0, [], '']);
  assert.deepEqual(d.srv.wipeOrder, []);
  d.srv.online = true;
  assert.equal(await d.sync.start(ME), true);
  assert.equal(d.store.getDraft(10).text, 'half a');
  await until(() => d.srv.messages.some((m) => m.content === 'unsent'), 'sent after signing in again');
});

test('a chosen logout cut short is finished at the next start, before anything is shown', async () => {
  const mark = { set: false };
  const first = await opened(undefined, { mark });
  await first.sync.flush();
  // The app dies right after the mark was written.
  mark.set = true;
  const signedOut = device(first.data, { mark });
  await signedOut.sync.finishWipe();
  assert.deepEqual([first.data.size, mark.set, signedOut.srv.wipeOrder], [0, false, ['secret', 'vault']]);

  // The same with the session still stored.
  first.data.set('owner', 1).set('draft:10', { text: 'old', replyToId: null });
  mark.set = true;
  const again = device(first.data, { mark });
  assert.equal(await again.sync.start(ME), true);
  assert.deepEqual([again.store.getDraft(10).text, first.data.get('owner'), mark.set], ['', 1, false]);
});

test('the mark stays until the disk is really empty', async () => {
  const mark = { set: false };
  const d = device(new Map<string, unknown>([['owner', 1]]), { mark, readable: false });
  await d.sync.stop(true);
  assert.equal(mark.set, true);
  assert.equal(await d.sync.start(ME), false);
});

test('an expiring tab does not write back what another tab has just wiped', async () => {
  const d = await opened();
  d.sync.setDraft(10, { text: 'late', replyToId: null });
  d.data.clear();
  await d.sync.stop(false);
  assert.equal(d.data.size, 0);
});

test('a message sent while a chat is loading for the first time is not lost to a new connection', async () => {
  const d = device();
  await d.sync.start(ME);
  d.srv.delay = 15;
  d.sync.openChat(10);
  await tick(5);
  d.srv.late = message(6); // after the server has read its page, before the answer and the socket
  d.sync.handle({ type: 'ws:connected' });
  await until(() => d.ids().includes(6), 'caught up');
});

test('a chat marked as unread is cleared by reading it, even with nothing new', async () => {
  const d = device();
  await d.sync.start(ME);
  await until(() => d.store.getConversation(10) !== null);
  await d.sync.loadChat(10);
  d.sync.markRead(10);
  const settings = { mutedUntil: null, archived: false, pinned: true, markedUnread: true };
  d.store.updateConversation(10, (c) => ({ ...c, settings }));
  d.srv.calls.length = 0;
  d.sync.markRead(10);
  assert.deepEqual(d.store.getConversation(10)?.settings, { ...settings, markedUnread: false });
  d.sync.markRead(10);
  await tick(5);
  assert.deepEqual(d.srv.calls, ['PATCH /api/chats/10/settings']);
});

test('a chat marked as unread and opened offline is cleared on the server once back', async () => {
  const d = await opened();
  d.sync.markRead(10);
  await tick(5);
  const settings = { mutedUntil: null, archived: false, pinned: false, markedUnread: true };
  d.store.updateConversation(10, (c) => ({ ...c, settings }));
  d.srv.online = false;
  d.sync.markRead(10);
  await tick(5);
  d.srv.calls.length = 0;
  d.srv.online = true;
  d.sync.handle({ type: 'ws:disconnected' });
  d.sync.handle({ type: 'ws:connected' });
  await tick(10);
  assert.equal(d.srv.calls.filter((call) => call.startsWith('PATCH')).length, 1);
  d.sync.handle({ type: 'ws:connected' });
  await tick(10);
  assert.equal(d.srv.calls.filter((call) => call.startsWith('PATCH')).length, 1, 'only once');
});

test('the line of new messages does not come back after everything was read', async () => {
  const d = await opened();
  d.store.patchChat(10, { firstUnreadId: 3 });
  d.sync.markRead(10);
  assert.equal(d.store.getChat(10).firstUnreadId, 3, 'it stays while the chat is open');
  d.close();
  assert.equal(d.store.getChat(10).firstUnreadId, null);
});

test('a flying postcard that is deleted brings the pigeon home in the list', async () => {
  const d = await opened();
  const arrivesAt = new Date(Date.now() + 600_000).toISOString();
  const flying = message(6, { postcard: { design: 'sea', arrivesAt, landed: false } as never });
  d.push(flying);
  await tick(5);
  d.store.updateConversation(10, (c) => ({ ...c, awayUntil: arrivesAt }));
  d.sync.handle({ type: 'message:updated', chatId: 10, message: { ...flying, postcard: null, deletedAt: arrivesAt } } as never);
  assert.equal(d.store.getConversation(10)?.awayUntil, null);
});

test('saved pages that break the app can be thrown away, without losing messages to send or drafts', async () => {
  const d = await opened();
  d.sync.setDraft(10, { text: 'a metà' } as never);
  d.srv.online = false;
  d.sync.send(10, { content: 'da spedire' } as never);
  await until(() => [...d.data.keys()].some((key) => key.startsWith('outbox')) && d.data.has('draft:10') && d.data.has('home') && d.data.has('chat:10'), 'saved');
  await d.sync.forgetPages();
  d.sync.handle({ type: 'message:new', chatId: 10, message: message(99) } as never);
  await tick(20);
  const left = [...d.data.keys()].map((key) => key.split(':')[0]).sort();
  assert.deepEqual([...new Set(left)], ['draft', 'outbox', 'owner']);
});

test('an answer lost while the socket stays up is asked for again', async () => {
  const d = await opened();
  d.srv.messages.push(message(6));
  d.srv.lose = 3;
  d.sync.handle({ type: 'ws:connected' });
  await until(() => d.ids().includes(6) && d.store.getConversation(10)?.lastMessage?.id === 6, 'caught up');
});

test('an undo that comes late does not bring back an old text', async () => {
  const d = await opened();
  const at = (ms: number, content: string) => message(5, { content, updatedAt: new Date(1_800_000_000_000 + ms).toISOString() } as never);
  d.sync.handle({ type: 'message:updated', chatId: 10, message: at(1000, 'nuovo') } as never);
  d.store.replace(10, at(0, 'vecchio'));
  assert.equal(d.store.getMessages(10).at(-1)?.content, 'nuovo');
  assert.equal(d.store.getConversation(10)?.lastMessage?.content, 'nuovo');
});

test('a message that disappears leaves no text in quotes, in the list or on the disk', async () => {
  const d = await opened();
  d.push(message(6, { content: 'segreto', expiresAt: new Date(Date.now() + 60_000).toISOString() }));
  d.push(message(7, { replyTo: { id: 6, content: 'segreto' } as never }));
  await until(() => JSON.stringify(d.data.get('chat:10') ?? '').includes('segreto'), 'saved');
  d.srv.messages = d.srv.messages.filter((m) => m.id < 6);
  const real = Date.now;
  Date.now = () => real() + 61_000;
  try {
    await until(() => !JSON.stringify([d.store.getMessages(10), d.store.getHome(), ...d.data.values()]).includes('segreto'), 'gone', 1200);
  } finally {
    Date.now = real;
  }
});

test('a phone with the wrong time still shows disappearing messages', async () => {
  const { isExpired, setServerTime } = await import('../src/data/model');
  const d = await opened();
  try {
    d.sync.handle({ type: 'hello', userId: 1, now: Date.now() - 3600_000 } as never);
    const inFiveMinutes = { expiresAt: new Date(Date.now() - 3600_000 + 300_000).toISOString() };
    assert.equal(isExpired(inFiveMinutes), false);
  } finally {
    setServerTime(Date.now());
  }
});

test('what the server already has as delivered is not confirmed again at every start', async () => {
  const calls = async (deliveredId?: number) => {
    const d = device();
    const real = d.store.applyHome.bind(d.store);
    d.store.applyHome = (h, ...rest) => { for (const c of h.conversations) Object.assign(c, { unread: 2, deliveredId }); real(h, ...rest); };
    await d.sync.start(ME);
    await until(() => d.store.getHome().loaded);
    await tick(450);
    return d.srv.calls.filter((call) => call.endsWith('/delivered')).length;
  };
  assert.equal(await calls(5), 0);
  assert.equal(await calls(4), 1);
  assert.equal(await calls(undefined), 1, 'an older server does not say');
});
