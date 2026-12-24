// Pigeon service worker: push notifications, and a shell so the app opens without a network.
// __BUILD__ is replaced after every export (scripts/inject-pwa.mjs), so each deploy installs a new worker
// with its own cache and deletes the old ones. Icons live in that cache too, so a new icon arrives with it.
const BUILD = '__BUILD__';
const CACHE = `pigeon-shell-${BUILD}`;
const SHELL = '/index.html';
const PRECACHE = [SHELL, '/manifest.json', '/icons/icon-192.png'];
// Every screen's code, filled in by the same script: a screen never opened before must open offline too.
const CODE = ['__CODE__'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // "reload" skips the browser's HTTP cache, which may still hold the previous deploy.
    await Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)));
    await Promise.all(CODE.map(async (url) => {
      // Files that did not change since the last deploy are copied, not downloaded.
      const known = await caches.match(url);
      await (known ? cache.put(url, known) : cache.add(url));
    }).map((work) => work.catch(() => undefined)));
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

/** Network first: a page is stale only when there is no network at all. */
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
      await cache.put(SHELL, response.clone());
    }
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
  if (response.ok && !(response.headers.get('content-type') || '').includes('text/html')) {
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
      data: { chatId, secret: Boolean(payload.data && payload.data.secret) },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = Number(event.notification.data && event.notification.data.chatId) || null;
  const secret = Boolean(event.notification.data && event.notification.data.secret);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (!open) {
      await self.clients.openWindow(chatId ? `/${secret ? 'secret' : 'chat'}/${chatId}` : '/');
      return;
    }
    const client = await open.focus().catch(() => open);
    if (chatId) client.postMessage({ type: 'pigeon:open-chat', chatId, secret });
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
