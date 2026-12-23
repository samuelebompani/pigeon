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

// Tapping a system notification focuses the open app (and navigates to the chat)
// or opens a new window straight on that chat.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const chatId = typeof data.chatId === 'number' ? data.chatId : null;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = all.find((client) => client.url.startsWith(self.location.origin)) || all[0];
    if (existing) {
      await existing.focus();
      if (chatId !== null) existing.postMessage({ type: 'pigeon:open-chat', chatId });
      return;
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(chatId !== null ? `/chat/${chatId}` : '/');
    }
  })());
});
