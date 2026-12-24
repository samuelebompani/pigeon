import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { RefreshResult } from '../src/data/http';
import { backoffDelay, createRealtime, tokenExpiry, type Realtime } from '../src/data/realtime-client';
import { tick } from './helpers';

const token = (expMs: number) => `x.${btoa(JSON.stringify({ exp: Math.floor(expMs / 1000) }))}.y`;
class FakeSocket {
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {}
  send(text: string) { this.sent.push(text); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
}
const live: Realtime[] = [];
afterEach(() => live.splice(0).forEach((r) => r.stop()));

function setup(refresh: () => Promise<RefreshResult> = async () => 'ok', expires = Date.now() + 900_000) {
  const sockets: FakeSocket[] = [];
  const events: string[] = [];
  const state = { token: token(expires) as string | null, refreshes: 0 };
  const rt = createRealtime({
    url: 'ws://x/ws', getToken: () => state.token, random: () => 0,
    refresh: async () => { state.refreshes += 1; return refresh(); },
    onEvent: (e) => events.push(e.type),
    createSocket: (url) => { const s = new FakeSocket(url); sockets.push(s); return s as unknown as WebSocket; },
  });
  live.push(rt);
  return { rt, sockets, events, state };
}

test('connects as a v2 client and restores the open chat after a drop', async () => {
  const { rt, sockets, events } = setup();
  rt.setFocus(10);
  rt.start();
  await tick();
  assert.match(sockets[0].url, /client=2/);
  sockets[0].open();
  sockets[0].onclose?.();
  assert.deepEqual(events, ['ws:connected', 'ws:disconnected']);
  rt.nudge();
  await tick();
  assert.equal(sockets.length, 2);
  sockets[1].open();
  assert.deepEqual(JSON.parse(sockets[1].sent[0]), { type: 'focus', chatId: 10 });
});

test('an expired token is refreshed first; a fresh one is not', async () => {
  const fresh = setup();
  fresh.rt.start();
  await tick();
  assert.equal(fresh.state.refreshes, 0);
  const stale = setup(async () => 'ok', Date.now() - 1000);
  stale.rt.start();
  await tick();
  assert.deepEqual([stale.state.refreshes, stale.sockets.length], [1, 1]);
});

test('gives up when the session is over, and ignores a slow answer after stop()', async () => {
  const over = setup(async () => 'expired', Date.now() - 1000);
  over.rt.start();
  await tick(20);
  assert.equal(over.sockets.length, 0);
  const slow = setup(async () => { await tick(20); return 'ok'; }, Date.now() - 1000);
  slow.rt.start();
  slow.rt.stop();
  await tick(40);
  assert.equal(slow.sockets.length, 0);
});

test('nudging many times opens one socket', async () => {
  const { rt, sockets } = setup();
  rt.start();
  rt.nudge();
  rt.nudge();
  await tick();
  assert.equal(sockets.length, 1);
});

test('the server is told the chat is not watched while the app is in the background', async () => {
  const { rt, sockets } = setup();
  rt.start();
  await tick();
  sockets[0].open();
  rt.setFocus(7);
  rt.setActive(false, false);
  assert.equal(rt.getActiveFocus(), null);
  assert.deepEqual(JSON.parse(sockets[0].sent.at(-1)!), { type: 'focus', chatId: null });
});

test('bad frames are ignored; delays grow, are spread out and have a ceiling', async () => {
  const { rt, sockets, events } = setup();
  rt.start();
  await tick();
  sockets[0].open();
  for (const data of ['nope', 'null', '{}', '{"type":"pong"}']) sockets[0].onmessage?.({ data });
  assert.deepEqual(events, ['ws:connected', 'pong']);
  assert.ok(backoffDelay(1, 0) < backoffDelay(4, 0));
  assert.ok(backoffDelay(3, 0) < backoffDelay(3, 1));
  assert.equal(backoffDelay(50, 1), 30_000);
  assert.equal(tokenExpiry('garbage'), null);
});

test('in the background the phone closes the socket at once, and nothing reopens it', async () => {
  const { rt, sockets, events } = setup();
  rt.start();
  await tick();
  sockets[0].open();
  rt.setActive(false, true);
  assert.equal(sockets[0].readyState, 3);
  assert.equal(events.at(-1), 'ws:disconnected');
  rt.nudge();
  await tick();
  assert.equal(sockets.length, 1);
  rt.setActive(true, true);
  await tick();
  assert.equal(sockets.length, 2);
});

test('a socket dropped while connecting is closed when it opens after all', async () => {
  const { rt, sockets, events } = setup();
  rt.start();
  await tick();
  let closed = 0;
  // Like React Native on Android: closing does nothing before the connection exists.
  sockets[0].close = () => { if (sockets[0].readyState === 1) closed += 1; };
  rt.stop();
  sockets[0].open();
  assert.deepEqual([closed, events], [1, []]);
});
