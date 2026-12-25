import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MessageV2 } from '@pigeon/shared';
import { ApiRequestError } from '../src/data/http';
import { memoryDb } from '../src/data/local-db';
import type { OutboxEntry } from '../src/data/model';
import { Outbox, type OutboxDeps } from '../src/data/outbox';
import { message, noFiles, tick, until } from './helpers';

const offline = () => new ApiRequestError('common.network', '', 0);

/** A server that, like the real one, answers a repeated clientId with the message it already has. */
function setup(overrides: Partial<OutboxDeps> = {}, data = new Map<string, unknown>()) {
  const stored: MessageV2[] = [];
  const log = { posts: 0, uploads: 0, sent: [] as string[], timers: [] as Array<() => void>, last: [] as OutboxEntry[] };
  const accept = (entry: OutboxEntry) => {
    log.posts += 1;
    let found = stored.find((m) => m.clientId === entry.clientId);
    if (!found) stored.push((found = message(stored.length + 1, { clientId: entry.clientId, content: entry.content, chatId: entry.chatId })));
    return found;
  };
  const deps: OutboxDeps = {
    db: memoryDb(data), files: noFiles,
    upload: async () => { log.uploads += 1; return 77; },
    post: async (entry) => accept(entry),
    onChange: (_chatId, entries) => { log.last = entries; },
    onSent: (entry) => { log.sent.push(entry.content); },
    setTimer: (run) => { log.timers.push(run); return log.timers.length; },
    clearTimer: () => undefined,
    ...overrides,
  };
  return { box: new Outbox(deps), log, stored, data, accept };
}

test('keeps the order while offline and sends everything once back', async () => {
  let online = false;
  const s = setup({ post: async (entry) => { if (!online) throw offline(); await tick(Math.random() * 4); return s.accept(entry); } });
  for (const text of ['a', 'b', 'c', 'd']) s.box.enqueue(10, { content: text });
  assert.deepEqual(s.log.last.map((e) => e.content), ['a', 'b', 'c', 'd'], 'shown at once');
  await until(() => s.log.timers.length === 1, 'one retry planned');
  assert.equal(s.stored.length, 0);
  online = true;
  s.log.timers[0]();
  await until(() => s.log.sent.length === 4, 'all sent');
  assert.deepEqual(s.stored.map((m) => m.content), ['a', 'b', 'c', 'd']);
  await until(() => s.data.size === 0, 'disk is empty');
});

test('an answer lost on the way does not create a duplicate', async () => {
  let first = true;
  const s = setup({
    post: async (entry) => {
      const saved = s.accept(entry);
      if (first) { first = false; throw offline(); }
      return saved;
    },
  });
  s.box.enqueue(10, { content: 'once' });
  await until(() => s.log.timers.length === 1, 'retry planned');
  s.log.timers[0]();
  await until(() => s.log.sent.length === 1, 'sent');
  assert.equal(s.log.posts, 2);
  assert.equal(s.stored.length, 1);
});

test('messages survive a restart, in order, ahead of new ones', async () => {
  const data = new Map<string, unknown>();
  const before = setup({ post: async () => { throw offline(); } }, data);
  const id = before.box.enqueue(10, { content: 'old 1' });
  before.box.enqueue(10, { content: 'old 2' });
  await until(() => data.size === 2 && before.log.timers.length > 0, 'saved');
  before.box.stop();

  const after = setup({}, data);
  after.box.enqueue(10, { content: 'new' });
  await until(() => after.log.sent.length === 3, 'sent after restart');
  assert.deepEqual(after.log.sent, ['old 1', 'old 2', 'new']);
  assert.equal(after.stored[0].clientId, id, 'same clientId, so the server can spot a repeat');
});

test('a refused message fails alone; retry and discard work', async () => {
  let refuse = true;
  const s = setup({
    post: async (entry) => {
      if (refuse && entry.content === 'bad') throw new ApiRequestError('chat.too_long', '', 400);
      return s.accept(entry);
    },
  });
  const bad = s.box.enqueue(10, { content: 'bad' });
  s.box.enqueue(10, { content: 'good' });
  await until(() => s.log.sent.includes('good'), 'next one goes');
  assert.deepEqual(s.box.list(10).map((e) => [e.state, e.errorCode]), [['failed', 'chat.too_long']]);
  refuse = false;
  await s.box.retry(bad);
  await until(() => s.log.sent.includes('bad'), 'retried');
  refuse = true;
  const again = s.box.enqueue(10, { content: 'bad' });
  await until(() => s.box.list(10)[0]?.state === 'failed', 'failed again');
  await s.box.discard(again);
  assert.equal(s.box.size, 0);
  assert.equal(s.data.size, 0);
});

test('one stuck chat does not hold the others', async () => {
  const s = setup({ post: async (entry) => (entry.chatId === 10 ? new Promise<never>(() => undefined) : s.accept(entry)) });
  s.box.enqueue(10, { content: 'stuck' });
  s.box.enqueue(20, { content: 'free' });
  await until(() => s.log.sent.includes('free'), 'other chat');
});

test('a retry after the upload does not send the file again', async () => {
  let online = false;
  const s = setup({ post: async (entry) => {
    assert.equal(entry.attachment?.mediaId, 77);
    if (!online) throw offline();
    return s.accept(entry);
  } });
  s.box.enqueue(10, { attachment: { kind: 'image', uri: 'file://a.jpg', mime: 'image/jpeg', name: 'a.jpg' } });
  await until(() => s.log.timers.length === 1, 'retry planned');
  online = true;
  s.log.timers[0]();
  await until(() => s.log.sent.length === 1, 'sent');
  assert.equal(s.log.uploads, 1);
});

test('discarding stops a running upload, and stop() sends nothing more', async () => {
  let aborted = false;
  const s = setup({
    upload: (_entry, _file, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(new ApiRequestError('common.cancelled', '', 0)); });
    }),
  });
  const id = s.box.enqueue(10, { attachment: { kind: 'file', uri: 'x', mime: 'a/b', name: 'x' } });
  await tick(20);
  await s.box.discard(id);
  await tick(20);
  assert.ok(aborted);
  assert.equal(s.log.posts, 0);
  s.box.stop();
  s.box.enqueue(10, { content: 'late' });
  await tick(20);
  assert.equal(s.log.posts, 0);
});

test('a message that could not be saved is still sent, is marked, and warns once when it has to wait', async () => {
  let online = false;
  let warnings = 0;
  const s = setup({
    db: { ...memoryDb(), save: async () => false },
    onUnsaved: () => { warnings += 1; },
    post: async (entry) => { if (!online) throw offline(); return s.accept(entry); },
  });
  s.box.enqueue(10, { content: 'a' });
  s.box.enqueue(20, { content: 'b' });
  await until(() => s.log.timers.length > 0 && warnings > 0, 'warned');
  assert.ok(s.box.list(10)[0].unsaved);
  await tick(20);
  assert.equal(warnings, 1);
  online = true;
  s.log.timers[0]();
  await until(() => s.log.sent.length === 2, 'sent');
});

test('a file that could not be copied marks its message as unsaved', async () => {
  const s = setup({
    files: { ...noFiles, keep: async () => { throw new Error('disk full'); } }, post: async () => { throw offline(); },
  });
  s.box.enqueue(10, { attachment: { kind: 'image', uri: 'blob:x', mime: 'image/jpeg', name: 'a.jpg' } });
  await until(() => Boolean(s.box.list(10)[0].unsaved), 'marked');
});

test('being offline for long does not use up the patience for a busy server', async () => {
  let answer: () => Error | null = offline;
  const s = setup({ post: async (entry) => { const error = answer(); if (error) throw error; return s.accept(entry); } });
  s.box.enqueue(10, { content: 'a' });
  for (let i = 0; i < 12; i++) {
    await until(() => s.log.timers.length === i + 1, 'retry planned');
    if (i === 10) answer = () => new ApiRequestError('common.server', '', 503);
    if (i === 11) answer = () => null;
    s.log.timers[i]();
  }
  await until(() => s.log.sent.length === 1, 'sent');
});

test('a server in trouble for a while does not turn messages into failed ones', async () => {
  let up = false;
  const s = setup({ post: async (entry) => { if (!up) throw new ApiRequestError('common.server', '', 502); return s.accept(entry); } });
  for (let i = 0; i < 12; i += 1) {
    s.box.enqueue(10, { content: `t${i}` });
    await tick(4);
  }
  assert.ok(s.log.last.every((e) => e.state === 'sending'));
  up = true;
  s.box.kick();
  await until(() => s.log.sent.length === 12, 'all sent');
  assert.deepEqual(s.log.sent, Array.from({ length: 12 }, (_, i) => `t${i}`));
});

test('a message cancelled in another tab is not sent, one that never reached the disk is', async () => {
  let up = false;
  const s = setup({ post: async (entry) => { if (!up) throw offline(); return s.accept(entry); } });
  s.box.enqueue(10, { content: 'cancelled' });
  await until(() => s.data.size === 1 && s.log.timers.length === 1);
  s.data.clear();
  up = true;
  s.box.kick();
  await until(() => s.log.last.length === 0);
  assert.equal(s.stored.length, 0);

  const full = memoryDb(new Map());
  const t = setup({ db: { ...full, save: async () => false } });
  t.box.enqueue(10, { content: 'only in memory' });
  await until(() => t.log.sent.length === 1, 'sent');
});

test('two tabs that write in the same millisecond keep both messages; older saved ones are still found', async () => {
  const data = new Map<string, unknown>();
  const real = Date.now;
  const at = real();
  Date.now = () => at;
  const dead = { post: async () => { throw offline(); } };
  try {
    setup(dead, data).box.enqueue(10, { content: 'one' });
    setup(dead, data).box.enqueue(10, { content: 'two' });
    await until(() => data.size === 2, 'both saved');
  } finally {
    Date.now = real;
  }
  const [[, row]] = [...data];
  data.set('outbox:0000000000000005', { ...(row as object), clientId: 'old', seq: 5, content: 'older version' });
  const s = setup({}, data);
  s.box.kick();
  await until(() => s.log.sent.length === 3 && data.size === 0, 'all sent and removed');
  assert.equal(s.log.sent[0], 'older version');
});
