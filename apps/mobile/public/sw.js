// Minimal service worker. It exists so the web app qualifies as an installable
// PWA (Chrome requires a fetch handler). It deliberately caches nothing: every
// request goes straight to the network, so private chats are never stored on disk.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // No respondWith(): the browser handles the request normally (network only).
});
