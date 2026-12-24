/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryDb, resilientDb } from '../data/local-db';
import { processLocks, strictRecords, webLocks } from './adapters';
import { SecretError } from './errors';
import { SecretChats } from './manager';
import type { SecretPlatform, SecretTransport } from './platform';
import { deriveChains, encryptLetter, fromBase64, generateKeyPair, MAX_JUMP, toBase64, work, type Sealed } from './protocol';
import { Disk, FakeServer, Life, offline, platformOn, Refused, wire } from './testing';
import { createWipe } from './wipe';

const code = (expected: string) => (err: unknown) => err instanceof SecretError && err.code === expected;
const texts = async (chats: SecretChats, id: number) => (await chats.openChat(id)).map((m) => `${m.mine ? '>' : '<'}${m.text}${m.mine ? `:${m.state}` : ''}`);

async function opened(hooksA: Parameters<typeof wire>[1] = {}) {
  const server = new FakeServer();
  const [diskA, diskB] = [new Disk(), new Disk()];
  const timers: Array<() => void> = [];
  const a = new SecretChats(platformOn(diskA, { timers }), wire(server.as(1), hooksA), 1);
  const b = new SecretChats(platformOn(diskB), server.as(2), 2);
  const { chatId } = await a.request('bruno');
  await b.sync();
  await b.accept(chatId);
  await a.sync();
  return { server, diskA, diskB, a, b, chatId, timers };
}
const noReuse = (server: FakeServer) => {
  for (const [slot, bodies] of server.posted) assert.equal(bodies.size, 1, `counter used twice: ${slot}`);
};

test('request, accept, talk both ways, safety number, unread, verified', async () => {
  const { server, a, b, chatId } = await opened();
  assert.deepEqual([a.getChat(chatId)?.status, b.getChat(chatId)?.status], ['open', 'open']);
  assert.match(a.getChat(chatId)!.safetyNumber!, /^\d{60}$/);
  assert.equal(a.getChat(chatId)!.safetyNumber, b.getChat(chatId)!.safetyNumber);
  let changes = 0;
  const unsubscribe = b.subscribe(() => (changes += 1));
  await a.send(chatId, 'ciao');
  await a.flush(chatId);
  await b.catchUp(chatId);
  assert.ok(changes > 0);
  unsubscribe();
  assert.equal(b.getChat(chatId)!.unread, 1);
  assert.equal(b.getChat(chatId)!.last!.text, 'ciao');
  await b.markRead(chatId);
  assert.equal(b.getChat(chatId)!.unread, 0);
  await b.send(chatId, 'ehi');
  await b.flush(chatId);
  await a.catchUp(chatId);
  assert.deepEqual(await texts(a, chatId), ['>ciao:sent', '<ehi']);
  assert.deepEqual(await texts(b, chatId), ['<ciao', '>ehi:sent']);
  assert.ok(server.envelopes.every((e) => e.ciphertext === ''), 'everything was acknowledged');
  await a.setVerified(chatId, true);
  assert.equal(a.getChat(chatId)!.verified, true);
  assert.equal(b.getChat(chatId)!.verified, false);
});

test('limits and wrong moments give typed errors', async () => {
  const { a, b, chatId } = await opened();
  await assert.rejects(a.send(chatId, '  '), code('secret.empty'));
  await assert.rejects(a.send(chatId, 'x'.repeat(1001)), code('secret.too_long'));
  await a.send(chatId, '🕊'.repeat(1000));
  await assert.rejects(a.send(999, 'x'), code('secret.not_found'));
  await assert.rejects(a.request('nobody'), code('secret.user_not_found'));
  await assert.rejects(a.request('bruno'), code('secret.already_open'));
  const next = (await b.request('anna')).chatId;
  await assert.rejects(b.send(next, 'x'), code('secret.not_accepted'));
  await a.sync();
  assert.equal(a.getChat(next)!.status, 'incoming');
  await assert.rejects(a.send(next, 'x'), code('secret.not_accepted'));
  await a.close(next); // decline
  await b.sync();
  assert.equal(b.getChat(next)!.status, 'closed');
});

test('neither keys nor texts reach the server or the disk in the clear', async () => {
  const { server, a, diskA, chatId } = await opened();
  await a.send(chatId, 'parola-segreta');
  await a.flush(chatId);
  const outside = JSON.stringify([...server.envelopes, ...diskA.written]);
  for (const word of ['parola-segreta', Buffer.from('parola-segreta').toString('base64').slice(0, 16), 'mySecret', 'outbox']) assert.ok(!outside.includes(word), word);
});

test('concurrent sends, on one instance and on two tabs, never share a counter', async () => {
  const server = new FakeServer();
  const disk = new Disk();
  const locks = processLocks(); // stands for Web Locks: shared by both tabs
  const tab1 = new SecretChats(platformOn(disk, { locks }), server.as(1), 1);
  const tab2 = new SecretChats(platformOn(disk, { locks }), server.as(1), 1);
  const b = new SecretChats(platformOn(new Disk()), server.as(2), 2);
  const { chatId } = await tab1.request('bruno');
  await b.sync();
  await b.accept(chatId);
  await tab1.sync();
  await tab2.start();
  await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? tab1 : tab2).send(chatId, `m${i}`)));
  await Promise.all([tab1.flush(chatId), tab2.flush(chatId)]);
  noReuse(server);
  assert.deepEqual(server.envelopes.map((e) => e.counter), Array.from({ length: 30 }, (_, i) => i));
  await Promise.all([b.catchUp(chatId), b.catchUp(chatId), b.catchUp(chatId)]);
  assert.equal((await b.openChat(chatId)).length, 30);
  await b.send(chatId, 'for both tabs');
  await b.flush(chatId);
  await Promise.all([tab1.catchUp(chatId), tab2.catchUp(chatId)]);
  assert.equal((await tab1.openChat(chatId)).filter((m) => !m.mine).length, 1);
});

test('without shared locks a second tab is noticed instead of overwriting', async () => {
  const { server, diskA, a, chatId } = await opened();
  const other = new SecretChats(platformOn(diskA), server.as(1), 1);
  await other.start();
  const results = await Promise.allSettled([a.send(chatId, 'one'), other.send(chatId, 'two')]);
  for (const r of results) if (r.status === 'rejected') assert.ok(code('secret.busy')(r.reason));
  assert.ok(results.some((r) => r.status === 'fulfilled'));
  await a.flush(chatId);
  noReuse(server);
});

test('lost answers: the same envelope goes again, and an acknowledged one counts as sent', async () => {
  let mode: 'ok' | 'never-arrives' | 'answer-lost' = 'ok';
  const { server, a, b, chatId, timers } = await opened({
    before: (n) => { if (n === 'send' && mode === 'never-arrives') throw offline(); },
    after: (n) => { if (n === 'send' && mode === 'answer-lost') throw offline(); },
  });
  mode = 'never-arrives';
  await a.send(chatId, 'uno');
  await a.flush(chatId);
  assert.deepEqual(await texts(a, chatId), ['>uno:sending']);
  mode = 'answer-lost';
  await a.flush(chatId);
  await b.catchUp(chatId); // acknowledged: the server now only remembers the counter
  mode = 'ok';
  assert.ok(timers.length >= 2, 'a retry was planned');
  timers.at(-1)!();
  await a.flush(chatId);
  assert.deepEqual(await texts(a, chatId), ['>uno:sent']);
  noReuse(server);
  await b.catchUp(chatId);
  assert.deepEqual(await texts(b, chatId), ['<uno']);
});

test('a refused letter fails, the next ones pass, and retry uses a new key', async () => {
  let refuse = true;
  const { server, a, b, chatId } = await opened({ before: (n) => { if (n === 'send' && refuse) { refuse = false; throw new Refused('secret.envelope_invalid', 400); } } });
  await a.send(chatId, 'uno');
  await a.send(chatId, 'due');
  await a.flush(chatId);
  assert.deepEqual(await texts(a, chatId), ['>uno:failed', '>due:sent']);
  await a.retry(chatId, 1);
  assert.equal(await a.retry(chatId, 1), null, 'only once');
  await a.flush(chatId);
  assert.deepEqual(await texts(a, chatId), ['>due:sent', '>uno:sent']);
  noReuse(server);
  await b.catchUp(chatId);
  assert.deepEqual(await texts(b, chatId), ['<due', '<uno']);
  assert.equal(b.getChat(chatId)!.missing, 1);
});

test('a failed save sends nothing and does not acknowledge', async () => {
  const { server, a, chatId, diskB } = await opened();
  const life = new Life();
  const disk = new Disk();
  Object.assign(disk, { vault: diskB.vault, records: diskB.records });
  const full = platformOn(disk, { life });
  const set = full.records.set;
  let broken = true;
  full.records.set = async (k, v) => { if (broken) throw new Error(`disk full: ${v}`); return set(k, v); };
  const b2 = new SecretChats(full, server.as(2), 2);
  await assert.rejects(b2.start(), code('secret.storage'));
  assert.equal(b2.getProblem()?.code, 'secret.storage');
  assert.equal(b2.getChat(chatId)!.status, 'open', 'what was saved can still be read');
  await assert.rejects(b2.send(chatId, 'x'), (err) => code('secret.storage')(err) && !/disk full/.test(String(err)));
  assert.equal(server.envelopes.length, 0);
  await a.send(chatId, 'uno');
  await a.flush(chatId);
  await assert.rejects(b2.catchUp(chatId), code('secret.storage'));
  assert.notEqual(server.envelopes[0].ciphertext, '', 'still on the server');
  broken = false;
  await b2.catchUp(chatId);
  assert.equal(b2.getProblem(), null);
  assert.deepEqual(await texts(b2, chatId), ['<uno']);
});

test('dying at every single step loses nothing, repeats nothing and reuses no key', async () => {
  // Run the whole story once per step, kill the process there, start again and finish it.
  let survived = 0;
  for (let dieAt = 0; ; dieAt += 1) {
    const server = new FakeServer();
    const disk = new Disk();
    const b = new SecretChats(platformOn(new Disk()), server.as(2), 2);
    const story = async (life: Life) => {
      const die = () => life.step();
      const a = new SecretChats(platformOn(disk, { life }), wire(server.as(1), { before: die, after: die }), 1);
      await a.start();
      const known = a.getChats().find((c) => c.status !== 'closed');
      const chatId = known?.chatId ?? (await a.request('bruno')).chatId;
      if (server.chats.get(chatId)!.info.status === 'pending') {
        await b.sync();
        await b.accept(chatId);
        await b.send(chatId, 'b1');
        await b.send(chatId, 'b2');
        await b.flush(chatId);
      }
      await a.sync();
      const mine = (await a.openChat(chatId)).filter((m) => m.mine).map((m) => m.text);
      for (const text of ['a1', 'a2']) if (!mine.includes(text)) await a.send(chatId, text);
      await a.flush(chatId);
      await a.catchUp(chatId);
      return { a, chatId };
    };
    const life = new Life(dieAt);
    const died = await story(life).then(() => false, () => true);
    life.dead = true;
    await new Promise<void>((resolve) => { setImmediate(resolve); }); // let work in the background hit the dead process
    const { a, chatId } = await story(new Life());
    await a.sync();
    noReuse(server);
    assert.equal(server.chats.size, 1, `step ${dieAt}: the request was not repeated`);
    assert.deepEqual((await texts(a, chatId)).sort(), ['<b1', '<b2', '>a1:sent', '>a2:sent'], `step ${dieAt}`);
    await b.catchUp(chatId);
    assert.deepEqual(await texts(b, chatId), ['>b1:sent', '>b2:sent', '<a1', '<a2'], `step ${dieAt}`);
    if (!died) break;
    survived += 1;
  }
  assert.ok(survived > 60, `${survived} steps`);
});

test('dying at every step of an accept: the same key is offered again', async () => {
  for (let dieAt = 0; ; dieAt += 1) {
    const server = new FakeServer();
    const a = new SecretChats(platformOn(new Disk()), server.as(1), 1);
    const { chatId } = await a.request('bruno');
    const disk = new Disk();
    const story = async (life: Life) => {
      const die = () => life.step();
      const b = new SecretChats(platformOn(disk, { life }), wire(server.as(2), { before: die, after: die }), 2);
      await b.start();
      if (b.getChat(chatId)!.status === 'incoming') await b.accept(chatId);
      return b;
    };
    const died = await story(new Life(dieAt)).then(() => false, () => true);
    const b = await story(new Life());
    assert.equal(b.getChat(chatId)!.status, 'open', `step ${dieAt}`);
    await a.sync();
    await a.send(chatId, 'ciao');
    await a.flush(chatId);
    await b.catchUp(chatId);
    assert.deepEqual(await texts(b, chatId), ['<ciao'], `step ${dieAt}`);
    if (!died) break;
  }
});

test('a storage that went back in time is noticed: the letter fails and can be sent again', async () => {
  const { server, a, b, diskA, chatId } = await opened();
  const old = new Map(diskA.records);
  await a.send(chatId, 'uno');
  await a.flush(chatId);
  await b.catchUp(chatId);
  a.stop();
  diskA.records = old;
  const again = new SecretChats(platformOn(diskA), server.as(1), 1);
  await again.start();
  await again.send(chatId, 'due');
  await again.flush(chatId);
  assert.deepEqual(await texts(again, chatId), ['>due:failed']);
  await again.retry(chatId, 1);
  await again.flush(chatId);
  await b.catchUp(chatId);
  assert.deepEqual(await texts(b, chatId), ['<uno', '<due']);
});

test('tampering on the server is counted, never shown, and does not stop the chat', async () => {
  const { server, a, b, chatId } = await opened();
  for (const text of ['0', '1', '2', '3', '4', '5']) await a.send(chatId, text);
  await a.flush(chatId);
  const [e0, e1, e2, e3, e4] = server.envelopes;
  e0.nonce = e1.nonce;
  e1.ciphertext = e2.ciphertext;
  e2.senderId = 1; Object.assign(e2, { counter: 77 });
  e3.ciphertext = 'not base64';
  server.envelopes.push({ ...e4, id: server.nextId++ }); // replay under a new id
  await b.catchUp(chatId);
  assert.deepEqual(await texts(b, chatId), ['<4', '<5']);
  assert.equal(b.getChat(chatId)!.unreadable, 4);
  await a.send(chatId, 'after');
  await a.flush(chatId);
  await b.catchUp(chatId);
  assert.equal(b.getChat(chatId)!.last!.text, 'after');
});

test('a server that repeats one page for ever does not trap the app', async () => {
  const { server, diskB, chatId } = await opened();
  let calls = 0;
  const junk = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, chatId, senderId: 1, counter: i, nonce: 'x', ciphertext: 'x', createdAt: '' }));
  const lying: SecretTransport = { ...server.as(2), envelopes: async () => (calls += 1, { envelopes: junk, hasMore: true }) };
  const b = new SecretChats(platformOn(diskB), lying, 2);
  await b.start();
  assert.equal(calls, 2);
  assert.equal(b.getChat(chatId)!.unreadable, 200);
});

test('an earlier letter the socket lost is not destroyed by a later one', async () => {
  const { server, a, b, chatId } = await opened();
  await a.send(chatId, 'lost event');
  await a.send(chatId, 'seen event');
  await a.flush(chatId);
  b.handleEvent({ type: 'secret:envelope', envelope: { ...server.envelopes[1] } });
  await b.catchUp(chatId);
  assert.deepEqual(await texts(b, chatId), ['<lost event', '<seen event']);
  b.handleEvent({ type: 'secret:envelope' });
  b.handleEvent({ type: 'secret:updated' });
  b.handleEvent({ type: 'message:new' });
});

test('letters that arrive before we know about the acceptance are read', async () => {
  const server = new FakeServer();
  const a = new SecretChats(platformOn(new Disk()), server.as(1), 1);
  const b = new SecretChats(platformOn(new Disk()), server.as(2), 2);
  const { chatId } = await a.request('bruno');
  await b.sync();
  await b.accept(chatId);
  await b.send(chatId, 'presto');
  await b.flush(chatId);
  await a.catchUp(chatId);
  assert.deepEqual(await texts(a, chatId), ['<presto']);
});

test('changed keys: flagged, verified mark lost, sending blocked, old answers harmless', async () => {
  const { server, a, chatId } = await opened();
  await a.setVerified(chatId, true);
  const [info] = (await server.as(1).list()).chats;
  a.handleEvent({ type: 'secret:updated', chat: { ...info, status: 'pending', accepterKey: null } });
  await a.sync();
  assert.deepEqual([a.getChat(chatId)!.verified, a.getChat(chatId)!.keysChanged], [true, false]);
  const before = a.getChat(chatId)!.safetyNumber;
  server.chats.get(chatId)!.info.accepterKey = Buffer.alloc(32, 7).toString('base64');
  await a.sync();
  const view = a.getChat(chatId)!;
  assert.deepEqual([view.verified, view.keysChanged, view.safetyNumber], [false, true, before]);
  await assert.rejects(a.send(chatId, 'x'), code('secret.keys_changed'));
  await assert.rejects(a.setVerified(chatId, true), code('secret.keys_changed'));
});

test('a poisoned key from the server never opens a chat', async () => {
  for (const key of [Buffer.alloc(32).toString('base64'), 'AAAA', 'nonsense!', null]) {
    const server = new FakeServer();
    const a = new SecretChats(platformOn(new Disk()), server.as(1), 1);
    const { chatId } = await a.request('bruno');
    const row = server.chats.get(chatId)!;
    Object.assign(row.info, { status: 'accepted', accepterKey: key ?? row.info.requesterKey }); // null: reflect ours
    await a.sync();
    assert.deepEqual([a.getChat(chatId)!.status, a.getChat(chatId)!.keysChanged], ['outgoing', true]);
    await assert.rejects(a.send(chatId, 'x'), code('secret.keys_changed'));

    const other = new FakeServer();
    const b = new SecretChats(platformOn(new Disk()), other.as(2), 2);
    const { chat } = await other.as(1).request('bruno', key ?? 'AA==');
    await b.sync();
    await assert.rejects(b.accept(chat.chatId), code('secret.key_invalid'));
    assert.equal(other.chats.get(chat.chatId)!.info.status, 'pending');
  }
});

test('another device of mine accepted first: this one keeps nothing', async () => {
  const server = new FakeServer();
  const a = new SecretChats(platformOn(new Disk()), server.as(1), 1);
  const disk = new Disk();
  const phone = new SecretChats(platformOn(new Disk()), server.as(2), 2);
  const laptop = new SecretChats(platformOn(disk), server.as(2), 2);
  const { chatId } = await a.request('bruno');
  await Promise.all([phone.sync(), laptop.sync()]);
  await phone.accept(chatId);
  await assert.rejects(laptop.accept(chatId), code('secret.already_accepted'));
  assert.deepEqual([disk.vault.size, disk.records.size], [0, 0]);
  await assert.rejects(laptop.send(chatId, 'x'), SecretError);
});

test('closing destroys everything on both sides, also when offline', async () => {
  let down = false;
  const { server, a, b, diskA, diskB, chatId } = await opened({ before: () => { if (down) throw offline(); } });
  await a.send(chatId, 'addio');
  await a.flush(chatId);
  await b.catchUp(chatId);
  await b.openChat(chatId);
  await a.openChat(chatId);
  down = true;
  await a.close(chatId);
  assert.equal(diskA.vault.size, 0);
  assert.deepEqual([...diskA.records.keys()], [`secret.1.closing.${chatId}`]);
  assert.deepEqual([a.getChat(chatId)!.status, a.getMessages(chatId).length, a.getChat(chatId)!.last], ['closed', 0, null]);
  await assert.rejects(a.send(chatId, 'x'), code('secret.closed'));
  a.stop();
  const restarted = new SecretChats(platformOn(diskA), server.as(1), 1);
  await restarted.start();
  assert.equal(server.chats.get(chatId)!.info.status, 'closed', 'told at the next connection');
  assert.equal(diskA.records.size, 0);
  await b.sync();
  assert.deepEqual([diskB.vault.size, diskB.records.size, b.getMessages(chatId).length, b.getChat(chatId)!.status], [0, 0, 0, 'closed']);
  await assert.rejects(b.openChat(chatId).then((m) => { assert.equal(m.length, 0); return b.send(chatId, 'x'); }), code('secret.closed'));
});

test('logout destroys keys, texts and drafts of this person only, even with work in flight', async () => {
  const { server, a, diskA, chatId } = await opened();
  diskA.vault.set('secret.9.100', 'someone else');
  diskA.records.set('secret.9.100.state', 'someone else');
  await a.send(chatId, 'x');
  const busy = [a.send(chatId, 'y'), a.sync(), a.flush(chatId), a.request('bruno')].map((p) => p.catch(() => undefined));
  await a.destroyAll();
  await Promise.all(busy);
  assert.deepEqual([...diskA.vault.keys()], ['secret.9.100']);
  assert.deepEqual([...diskA.records.keys()], ['secret.9.100.state']);
  assert.deepEqual([a.getChats().length, a.getMessages(chatId).length], [0, 0]);
  await assert.rejects(a.send(chatId, 'x'), code('secret.signed_out'));
  await assert.rejects(a.request('bruno'), code('secret.signed_out'));
  noReuse(server);
});

test('lost storage shows as lost and is never started again', async () => {
  const { server, a, diskA, chatId } = await opened();
  a.stop();
  diskA.records.clear();
  const again = new SecretChats(platformOn(diskA), server.as(1), 1);
  await again.start();
  assert.equal(again.getChat(chatId)!.status, 'lost');
  await assert.rejects(again.send(chatId, 'x'), code('secret.keys_lost'));
});

test('hundreds of letters arrive page by page', async () => {
  const { a, b, chatId } = await opened();
  for (let i = 0; i < 230; i += 1) await a.send(chatId, `m${i}`);
  await a.flush(chatId);
  await b.catchUp(chatId);
  const got = await b.openChat(chatId);
  assert.deepEqual([got.length, got[0].text, got[229].text, b.getChat(chatId)!.missing], [230, 'm0', 'm229', 0]);
});

test('adapters: silent write errors become loud, Web Locks are used when present', async () => {
  const swallows = { get: async () => null, save: async () => true, remove: async () => undefined, entries: async () => [] };
  await assert.rejects(strictRecords(swallows).set('k', 'v'), 'saved, it says, but it does not read back');
  await assert.rejects(strictRecords({ ...memoryDb(), save: async () => false }).set('k', 'v'));
  await strictRecords(memoryDb()).set('k', 'v');
  const names: string[] = [];
  const locks = webLocks({ request: async (name, task) => (names.push(name), task()) });
  assert.equal(await locks.run('x', async () => 5), 5);
  assert.deepEqual(names, ['x']);
  const order: number[] = [];
  const local = webLocks(undefined);
  await Promise.allSettled([
    local.run('q', async () => { await new Promise((r) => setTimeout(r, 5)); order.push(1); throw new Error('no'); }),
    local.run('q', async () => void order.push(2)),
  ]);
  assert.deepEqual(order, [1, 2]);
});

// --- From the independent review ------------------------------------------------------------------------
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const nap = () => new Promise<void>((resolve) => { setTimeout(resolve, 20); });

/** Mallory (1) speaks the protocol by hand, Bruno (2) runs the app. */
async function withMallory(platform: SecretPlatform = platformOn(new Disk())) {
  const server = new FakeServer();
  const mallory = server.as(1);
  const pair = generateKeyPair(random);
  const { chatId } = (await mallory.request('bruno', toBase64(pair.publicKey))).chat;
  const b = new SecretChats(platform, server.as(2), 2);
  await b.start();
  await b.accept(chatId);
  await nap();
  const chains = deriveChains('requester', pair, fromBase64((await mallory.list()).chats[0].accepterKey), chatId);
  const post = (s: Sealed) => mallory.send(chatId, { counter: s.counter, nonce: toBase64(s.nonce), ciphertext: toBase64(s.ciphertext) });
  const junk = (counter: number) => post({ counter, nonce: random(24), ciphertext: random(144) });
  return { server, b, chatId, chains, post, junk };
}

test('200 junk letters cost one walk along the chain, in small batches with pauses, and are never repeated', async () => {
  const disk = new Disk();
  const { server, b, chatId, junk } = await withMallory(platformOn(disk));
  for (const counter of [400, 900, 1400, 1600]) await junk(counter); // climbs as far as the server lets it
  for (let i = 0; i < 200; i += 1) await junk(MAX_JUMP - i);
  const acks: number[] = [];
  const counted = wire(server.as(2), { after: (name) => { if (name === 'ack') acks.push(server.envelopes.filter((e) => !e.ciphertext).length); } });
  b.stop();
  const again = new SecretChats(platformOn(disk), counted, 2);
  let turns = 0;
  const timer = setInterval(() => (turns += 1), 0);
  const before = work.chainSteps;
  await again.start();
  clearInterval(timer);
  assert.ok(work.chainSteps - before <= MAX_JUMP + 1, `${work.chainSteps - before} steps`);
  assert.equal(again.getChat(chatId)!.unreadable, 204);
  assert.equal(acks.length, 21);
  assert.ok(acks.every((n, i) => n - (acks[i - 1] ?? 0) <= 10), 'ten at a time');
  assert.ok(turns >= 10, `the rest of the app got ${turns} turns`);
  again.stop();
  const third = new SecretChats(platformOn(disk), server.as(2), 2);
  const later = work.chainSteps;
  await third.start();
  assert.equal(work.chainSteps, later, 'nothing is left to do after a restart');
});

test('a database that only lives in memory: a clear problem, nothing acknowledged, letters wait on the server', async () => {
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    const { server, a, diskB, chatId, b } = await opened();
    b.stop();
    await a.send(chatId, 'preziosa');
    await a.flush(chatId);
    const working = platformOn(diskB);
    const broken = { ...working, records: strictRecords(resilientDb(async () => { throw new Error('no sqlite'); })) };
    const lame = new SecretChats(broken, server.as(2), 2);
    await assert.rejects(lame.start(), code('secret.storage'));
    assert.deepEqual([lame.getProblem()?.code, lame.getChat(chatId)!.status], ['secret.storage', 'unavailable']);
    await assert.rejects(lame.send(chatId, 'x'), code('secret.storage'));
    await assert.rejects(lame.request('anna'), code('secret.storage'));
    lame.handleEvent({ type: 'secret:envelope', envelope: { ...server.envelopes[0] } });
    await lame.sync();
    lame.stop();
    assert.notEqual(server.envelopes[0].ciphertext, '');
    const healthy = new SecretChats(working, server.as(2), 2);
    await healthy.start();
    assert.equal(healthy.getProblem(), null);
    assert.deepEqual(await texts(healthy, chatId), ['<preziosa']);

    // An accept in that state fails before the server hears of it, and closing still works.
    const other = new FakeServer();
    const { chat } = await other.as(1).request('bruno', toBase64(generateKeyPair(random).publicKey));
    const guest = new SecretChats({ ...platformOn(new Disk()), records: broken.records }, other.as(2), 2);
    await assert.rejects(guest.start(), code('secret.storage'));
    await assert.rejects(guest.accept(chat.chatId), code('secret.storage'));
    assert.equal(other.chats.get(chat.chatId)!.info.status, 'pending');
    await guest.close(chat.chatId);
    assert.equal(other.chats.get(chat.chatId)!.info.status, 'closed');
  } finally {
    console.warn = warn;
  }
});

test('dates: impossible ones are refused, future ones are shown as now, and neither pins a chat', async () => {
  const { b, chatId, chains, post } = await withMallory();
  const write = (chain: typeof chains.send, text: string, sentAt: number) => encryptLetter(chain, { chatId, senderId: 1 }, { text, sentAt }, random);
  const one = write(chains.send, 'impossible', Number.MAX_SAFE_INTEGER);
  const two = write(one.chain, 'year 3000', Date.UTC(3000, 0));
  await post(one.sealed);
  await post(two.sealed);
  await b.catchUp(chatId);
  const [letter, ...rest] = await b.openChat(chatId);
  assert.deepEqual([letter.text, rest.length, b.getChat(chatId)!.unreadable], ['year 3000', 0, 1]);
  assert.ok(letter.sentAt <= Date.now() && letter.sentAt === letter.arrivedAt);
  await nap();
  const next = (await b.request('anna')).chatId;
  assert.equal(b.getChats()[0].chatId, next);
});

test('a new name after verifying is reported, until verified again', async () => {
  const { server, b, chatId } = await opened();
  assert.deepEqual([b.getChat(chatId)!.verifiedAs, b.getChat(chatId)!.renamedSinceVerified], [null, false]);
  await b.setVerified(chatId, true);
  const seen = () => { const v = b.getChat(chatId)!; return [v.verified, v.verifiedAs?.name, v.partner.username, v.renamedSinceVerified]; };
  assert.deepEqual(seen(), [true, 'anna', 'anna', false]);
  server.names.set(1, 'carla');
  await b.sync();
  assert.deepEqual(seen(), [true, 'anna', 'carla', true]);
  await b.setVerified(chatId, true);
  assert.deepEqual(seen(), [true, 'carla', 'carla', false]);
  await b.setVerified(chatId, false);
  assert.deepEqual(seen(), [false, undefined, 'carla', false]);
});

test('the other account is deleted: letters go when told, a waiting request at the next sync', async () => {
  const { server, a, diskA, chatId } = await opened();
  await a.openChat(chatId);
  a.handleEvent({ type: 'chat:removed', chatId });
  await a.sync();
  assert.equal(a.getChat(chatId)!.status, 'open', 'the event alone destroys nothing');
  server.chats.delete(chatId);
  a.handleEvent({ type: 'chat:removed', chatId });
  for (let i = 0; i < 50 && diskA.records.size > 0; i += 1) await new Promise((r) => setTimeout(r, 2));
  assert.deepEqual([a.getChat(chatId)!.status, a.getMessages(chatId).length, diskA.vault.size, diskA.records.size], ['closed', 0, 0, 0]);

  const next = new FakeServer();
  const disk = new Disk();
  const c = new SecretChats(platformOn(disk), next.as(1), 1);
  const { chatId: asked } = await c.request('bruno');
  // An answer older than the request does not mention it.
  const old = new SecretChats(platformOn(disk), { ...next.as(1), list: async () => ({ chats: [] }) }, 1);
  await old.start();
  assert.equal(old.getChat(asked)!.status, 'outgoing');
  next.chats.delete(asked);
  await c.sync();
  assert.deepEqual([c.getChat(asked)!.status, disk.vault.size, disk.records.size], ['closed', 0, 0]);
});

test('a screen left before its letters are loaded leaves nothing in memory; a second screen keeps them', async () => {
  const { a, b, chatId } = await opened();
  await b.send(chatId, 'coo');
  await b.flush(chatId);
  await a.catchUp(chatId);
  const opening = a.openChat(chatId);
  a.leaveChat(chatId);
  await opening;
  assert.equal(a.getMessages(chatId).length, 0);
  await a.openChat(chatId);
  const second = a.openChat(chatId);
  a.leaveChat(chatId);
  await second;
  assert.equal(a.getMessages(chatId).length, 1);
  a.leaveChat(chatId);
  assert.equal(a.getMessages(chatId).length, 0);
});

test('a logout killed at any step: no key outlives the first record, and the next start finishes it', async () => {
  const server = new FakeServer();
  server.names = new Map([[1, 'anna'], [2, 'bruno'], [3, 'carla']]);
  const disk = new Disk();
  const a = new SecretChats(platformOn(disk), server.as(1), 1);
  for (const [id, name] of [[2, 'bruno'], [3, 'carla']] as const) {
    const other = new SecretChats(platformOn(new Disk()), server.as(id), id);
    const { chatId } = await other.request('anna');
    await a.sync();
    await a.accept(chatId);
    await other.sync();
    for (let i = 0; i < 3; i += 1) await other.send(chatId, `${name} ${i}`);
    await other.flush(chatId);
    await a.catchUp(chatId);
  }
  a.stop();
  const before = disk.records.size;
  assert.equal(disk.vault.size, 2);
  const at = (d: Disk, marks: Map<string, string>, life: Life) => {
    const platform = platformOn(d, { life });
    const wipe = createWipe({
      mark: {
        get: async (name) => marks.get(name) ?? null,
        set: async (name, value) => { life.step(); marks.set(name, value); },
        remove: async (name) => { life.step(); marks.delete(name); },
      },
      vault: { clear: async () => { life.step(); d.vault.clear(); } }, records: platform.records, locks: platform.locks,
    });
    return { wipe, chats: new SecretChats(platform, server.as(1), 1) };
  };
  let finished = false;
  for (let dieAt = 1; !finished; dieAt += 1) {
    assert.ok(dieAt < 500);
    const d = new Disk();
    d.vault = new Map(disk.vault);
    d.records = new Map(disk.records);
    const marks = new Map<string, string>();
    const dying = at(d, marks, new Life(dieAt));
    finished = await dying.wipe.run(() => dying.chats.destroyAll()).then(() => true, () => false);
    if (d.records.size < before) assert.equal(d.vault.size, 0, `step ${dieAt}: a key outlived a record`);
    assert.equal(marks.size, finished ? 0 : 1, `step ${dieAt}: the mark`);
    await at(d, marks, new Life()).wipe.finish();
    assert.deepEqual([d.vault.size, d.records.size, marks.size], [0, 0, 0], `step ${dieAt}`);
  }
  // Without a mark nothing is touched: the letters of somebody signed in are safe.
  await at(disk, new Map(), new Life()).wipe.finish();
  assert.deepEqual([disk.vault.size, disk.records.size], [2, before]);
});
