// Pigeon service worker: push notifications, and a shell so the app opens without a network.
// __BUILD__ is replaced after every export (scripts/inject-pwa.mjs), so each deploy installs a new worker
// with its own cache and deletes the old ones. Icons live in that cache too, so a new icon arrives with it.
const BUILD = '__BUILD__';
const CACHE = `pigeon-shell-${BUILD}`;
const SHELL = '/index.html';
const EXTRAS = ['/manifest.json', '/icons/icon-192.png'];
// Every screen's code, filled in by the same script: a screen never opened before must open offline too.
const CODE = ['__CODE__'];

/** How often a file may be answered with an error before an update goes on without it. */
const MAX_REFUSALS = 3;
const REFUSALS = '/__refusals';

const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html');

/** The page of exactly this build. During a deploy the server may still give the old one, or already a newer one. */
async function fetchShell() {
  // "reload" skips the browser's HTTP cache, which may still hold the previous deploy.
  const response = await fetch(new Request(SHELL, { cache: 'reload' }));
  if (!response.ok || !isHtml(response)) throw new Error('No page');
  const html = await response.clone().text();
  const scripts = [...html.matchAll(/<script[^>]+src="(\/_expo\/static\/[^"]+)"/g)].map((match) => match[1]);
  if (scripts.some((url) => !CODE.includes(url))) throw new Error('Page of another build');
  return { response, scripts };
}

/** Puts one code file in the cache. Returns false when the server answered, but not with the file. */
async function keepCode(cache, url) {
  // Files that did not change since the last deploy, or that a failed attempt already brought, are not downloaded.
  const known = await caches.match(url);
  const response = known || await fetch(url);
  // A missing file is answered with index.html.
  if (!response.ok || isHtml(response)) return false;
  await cache.put(url, response);
  return true;
}

// The old worker and its complete cache stay in charge until everything is here. A failed attempt keeps what it has
// downloaded, and the browser tries again at the next visit.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const { response, scripts } = await fetchShell();
    const results = await Promise.allSettled(CODE.map((url) => keepCode(cache, url)));
    if (results.some((r) => r.status === 'rejected')) throw new Error('Network lost');
    const refused = CODE.filter((_, i) => !results[i].value);
    if (refused.length > 0) {
      // One screen's file that never comes must not block updates for ever. Without the page's own scripts, though,
      // nothing would open.
      const before = await cache.match(REFUSALS);
      const count = (before ? Number(await before.text()) : 0) + 1;
      await cache.put(REFUSALS, new Response(String(count)));
      if (count < MAX_REFUSALS || refused.some((url) => scripts.includes(url))) throw new Error('Missing code');
    }
    await cache.put(SHELL, response);
    await Promise.all(EXTRAS.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('pigeon-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

const isPrivate = (url) => url.pathname.startsWith('/api/') || url.pathname === '/ws';
// File names here contain a hash of the content: the same address never changes.
const isHashed = (url) => url.pathname.startsWith('/_expo/static/') || url.pathname.startsWith('/assets/');
const isStable = (url) => url.pathname.startsWith('/lottie/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.json';

/**
 * Network first: a page is stale only when there is no network at all. The copy in the cache is always the one of
 * this build: a newer page would name scripts that are not here.
 */
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    // The proxy answers 5xx while the server restarts during a deploy.
    if (response.status < 500) return response;
    return (await cache.match(SHELL)) || response;
  } catch {
    return (await cache.match(SHELL)) || Response.error();
  }
}

async function hashed(request) {
  const cache = await caches.open(CACHE);
  const known = await cache.match(request);
  if (known) return known;
  const response = await fetch(request);
  // A missing file is answered with index.html: never keep that under a script's name.
  if (response.ok && !isHtml(response)) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function stable(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.status === 200) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const known = await cache.match(request);
    if (known) return known;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Messages, photos and anything from elsewhere never go into this cache.
  if (url.origin !== self.location.origin || isPrivate(url)) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (isHashed(url)) event.respondWith(hashed(request));
  else if (isStable(url)) event.respondWith(stable(request));
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const chatId = Number(payload.data && payload.data.chatId) || null;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // The visible app shows its own banner. Safari insists on a notification for every push, so not there.
    const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(self.navigator.userAgent);
    if (!safari && windows.some((client) => client.visibilityState === 'visible')) return;
    await self.registration.showNotification(payload.title || 'Pigeon', {
      body: payload.body || '',
      tag: payload.tag || (chatId ? `chat-${chatId}` : 'pigeon'),
      renotify: true,
      icon: '/icons/icon-192.png',
      data: { chatId, secret: Boolean(payload.data && payload.data.secret), admin: Boolean(payload.data && payload.data.admin) },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = Number(event.notification.data && event.notification.data.chatId) || null;
  const secret = Boolean(event.notification.data && event.notification.data.secret);
  const admin = Boolean(event.notification.data && event.notification.data.admin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (!open) {
      await self.clients.openWindow(admin ? '/admin' : chatId ? `/${secret ? 'secret' : 'chat'}/${chatId}` : '/');
      return;
    }
    const client = await open.focus().catch(() => open);
    if (admin) client.postMessage({ type: 'pigeon:open-admin' });
    else if (chatId) client.postMessage({ type: 'pigeon:open-chat', chatId, secret });
  })());
});

// The browser replaced the subscription: an open app registers the new one, otherwise the next start does.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      client.postMessage({ type: 'pigeon:resubscribe' });
    }
  })());
});
