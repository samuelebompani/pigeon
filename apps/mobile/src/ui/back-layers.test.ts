import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackLayers } from './back-layers';

type Entry = { state: { id: string } | null; url: string };
const wait = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

/** A tab with the history a browser keeps, and a router that listens like expo-router does. */
function tab(...ids: string[]) {
  const entries: Entry[] = ids.map((id) => ({ state: { id }, url: `/${id}` }));
  let at = entries.length - 1;
  const listeners: Array<(event: { stopImmediatePropagation: () => void }) => void> = [];
  const router: string[] = [];
  const go = (delta: number) => {
    setTimeout(() => {
      if (!entries[at + delta]) return;
      at += delta;
      let stopped = false;
      for (const listener of listeners) if (!stopped) listener({ stopImmediatePropagation: () => { stopped = true; } });
      if (!stopped) router.push(`${entries[at].state?.id} ${entries[at].url}`);
    }, 3);
  };
  const history = {
    get state() { return entries[at].state; },
    pushState: (state: Entry['state'], _: string, url: string) => { entries.splice(at + 1, Infinity, { state, url }); at += 1; },
    replaceState: (state: Entry['state'], _: string, url: string) => { entries[at] = { state, url }; },
    go,
  };
  const win = { history, location: { get href() { return entries[at].url; } }, addEventListener: (_: string, fn: never) => { listeners.push(fn); } };
  const layers = createBackLayers(win as never);
  return {
    ...layers, history, router, back: async () => { go(-1); await wait(); }, forward: async () => { go(1); await wait(); },
    now: () => entries[at].url, stack: () => entries.slice(0, at + 1).map((e) => e.url), size: () => entries.length,
  };
}
/** Opens a layer whose close handler removes it, as a component does. */
function layer(t: ReturnType<typeof tab>) {
  const it = { open: true, close: () => { if (it.open) { it.open = false; remove(); } } };
  const remove = t.open(() => it.close());
  return it;
}

test('Back closes the layer opened last, one at a time, and then leaves the screen', async () => {
  const t = tab('home', 'chat');
  const sheet = layer(t);
  await wait();
  const dialog = layer(t);
  await wait();
  await t.back();
  assert.deepEqual([sheet.open, dialog.open, t.now()], [true, false, '/chat']);
  await t.back();
  assert.equal(sheet.open, false);
  assert.deepEqual(t.router, []);
  assert.deepEqual(t.stack(), ['/home', '/chat']);
  await t.back();
  assert.deepEqual(t.router, ['home /home']);
});

test('closing by button leaves no entry behind, and Forward finds nothing', async () => {
  const t = tab('home', 'chat');
  const sheet = layer(t);
  await wait();
  assert.equal(t.stack().length, 3);
  sheet.close();
  await wait();
  assert.deepEqual(t.stack(), ['/home', '/chat']);
  await t.forward();
  assert.deepEqual(t.stack(), ['/home', '/chat']);
  await t.back();
  assert.equal(t.now(), '/home');
});

test('a menu item that opens a screen: at once, or while the step back is under way', async () => {
  for (const delay of [0, 1, 4, 20]) {
    const t = tab('home', 'chat');
    const menu = layer(t);
    await wait();
    menu.close();
    if (delay) await wait(delay);
    t.history.pushState({ id: 'info' }, '', '/info');
    await wait(30);
    assert.deepEqual(t.stack(), ['/home', '/chat', '/info'], `after ${delay} ms`);
    await t.back();
    assert.deepEqual(t.router, ['chat /chat']);
  }
});

test('a replace or a move back of the router counts only its own entries', async () => {
  const t = tab('home', 'chat');
  const dialog = layer(t);
  await wait();
  dialog.close();
  t.history.replaceState({ id: 'chat' }, '', '/other');
  await wait();
  assert.deepEqual(t.stack(), ['/home', '/other']);

  const u = tab('home', 'chat', 'info');
  const sheet = layer(u);
  await wait();
  sheet.close();
  u.history.go(-1);
  await wait(30);
  assert.deepEqual(u.stack(), ['/home', '/chat']);
  assert.deepEqual(u.router, ['chat /chat']);
});

test('one layer closing while another opens keeps Back working', async () => {
  const t = tab('home', 'chat');
  const menu = layer(t);
  await wait();
  menu.close();
  const sheet = layer(t);
  await wait();
  assert.equal(t.stack().length, 3);
  await t.back();
  assert.deepEqual([sheet.open, t.now()], [false, '/chat']);
});

test('a layer that refuses to close is still there for the next Back', async () => {
  const t = tab('home', 'chat');
  let asked = 0;
  t.open(() => { asked += 1; });
  await wait();
  await t.back();
  await t.back();
  assert.deepEqual([asked, t.now()], [2, '/chat']);
});
