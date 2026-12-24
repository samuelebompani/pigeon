import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ENTRY = '/_expo/static/js/entry-1.js';
const SCREEN = '/_expo/static/js/screen-1.js';
const html = (entry = ENTRY) => new Response(`<html><script src="${entry}" defer></script></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const script = () => new Response('code', { headers: { 'content-type': 'text/javascript' } });
type Answers = Record<string, () => Response>;

/** One browser: caches live on between attempts, as they do between visits. */
function browser(answers: Answers) {
  const all = new Map<string, Map<string, Response>>();
  const key = (r: unknown) => (typeof r === 'string' ? r : (r as { url: string }).url);
  const net = { answers, asked: [] as string[] };
  const fetch = async (request: unknown) => {
    net.asked.push(key(request));
    const answer = net.answers[key(request)];
    if (!answer) throw new TypeError('Failed to fetch');
    return answer();
  };
  const open = async (name: string) => {
    if (!all.has(name)) all.set(name, new Map());
    const store = all.get(name)!;
    return {
      match: async (r: unknown) => store.get(key(r))?.clone(),
      put: async (r: unknown, response: Response) => void store.set(key(r), response),
      add: async (r: unknown) => { const res = await fetch(r); if (!res.ok) throw new TypeError('bad'); store.set(key(r), res); },
    };
  };
  const caches = {
    open, keys: async () => [...all.keys()], delete: async (name: string) => all.delete(name),
    match: async (r: unknown) => [...all.values()].map((c) => c.get(key(r))).find(Boolean)?.clone(),
  };
  /** Installs a build; true when it takes over. */
  const install = async (build: string, code = [ENTRY, SCREEN]) => {
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = {
      addEventListener: (name: string, run: (event: unknown) => void) => { handlers[name] = run; },
      skipWaiting: async () => undefined, clients: { claim: async () => undefined }, location: { origin: 'https://x' },
    };
    class Request { constructor(public url: string) {} }
    vm.runInNewContext(SOURCE.replace("'__BUILD__'", `'${build}'`).replace("['__CODE__']", JSON.stringify(code)), { self, caches, fetch, Request, Response, URL });
    const fire = async (name: string) => {
      let work: Promise<unknown> = Promise.resolve();
      handlers[name]({ waitUntil: (p: Promise<unknown>) => { work = p; } });
      await work;
    };
    try {
      await fire('install');
    } catch {
      return false;
    }
    await fire('activate');
    return true;
  };
  return { all, net, install };
}
const good: Answers = { '/index.html': () => html(), [ENTRY]: script, [SCREEN]: script };

test('a complete build takes over and old caches go; icons are optional', async () => {
  const b = browser(good);
  b.all.set('pigeon-shell-old', new Map());
  assert.equal(await b.install('new'), true);
  assert.deepEqual([...b.all.keys()], ['pigeon-shell-new']);
  assert.ok([ '/index.html', ENTRY, SCREEN ].every((url) => b.all.get('pigeon-shell-new')!.has(url)));
});

test('a lost network keeps the old build, and the next attempt downloads only what is missing', async () => {
  const b = browser({ '/index.html': () => html(), [ENTRY]: script });
  b.all.set('pigeon-shell-old', new Map([['/index.html', html()]]));
  for (let i = 0; i < 5; i++) assert.equal(await b.install('new'), false);
  assert.ok(b.all.has('pigeon-shell-old'));
  b.net.answers = good;
  b.net.asked = [];
  assert.equal(await b.install('new'), true);
  assert.ok(!b.net.asked.includes(ENTRY));
});

test('a page answered in place of a script is never kept, and cannot block updates for ever', async () => {
  const b = browser({ ...good, [SCREEN]: () => html() });
  assert.deepEqual([await b.install('new'), await b.install('new'), await b.install('new')], [false, false, true]);
  assert.equal(b.all.get('pigeon-shell-new')!.has(SCREEN), false);
});

test('without its own script, or with the page of another build, it never takes over', async () => {
  const noEntry = browser({ ...good, [ENTRY]: () => new Response('', { status: 404 }) });
  const other = browser({ ...good, '/index.html': () => html('/_expo/static/js/entry-2.js') });
  for (let i = 0; i < 5; i++) assert.deepEqual([await noEntry.install('new'), await other.install('new')], [false, false]);
});
