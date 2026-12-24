import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fullEvent } from '../src/data/compat';
import { createApi, type Session } from '../src/data/http';
import { memoryDb } from '../src/data/local-db';
import { chatTitle } from '../src/data/model';
import { Store } from '../src/data/store';
import { Sync } from '../src/data/sync';
import { json, ME, noFiles, until } from './helpers';

// Recorded from the version 1 server (names shortened). Do not add fields: what is missing is the point.
const PARTNER = { id: 2, username: 'bruno', avatarEmoji: 'pigeon', avatarColor: 'amber' };
const MESSAGE = {
  id: 3, chatId: 1, userId: 2, content: 'answer', sticker: null, forwarded: false, linkPreview: null, voice: null, replyToId: 2,
  replyTo: { id: 2, userId: 1, content: 'hello', sticker: null, voice: false, deleted: false }, reactions: [],
  createdAt: '2026-12-24T19:19:38.418Z', updatedAt: '2026-12-24T19:19:38.418Z', editedAt: null, deletedAt: null, expiresAt: null,
  bookmarked: false, canEdit: false, canDelete: false,
};
const HOME = {
  conversations: [{ chatId: 1, partner: PARTNER, lastMessage: MESSAGE, unread: 1, lastActivity: MESSAGE.createdAt, pigeon: null, disappearingSeconds: 0 }],
  incoming: [{ chatId: 5, partner: PARTNER, requestedByMe: false, preview: 'ciao', requestedAt: MESSAGE.createdAt }], outgoing: [], totalUnread: 1,
};
const CHAT = {
  chatId: 1, status: 'accepted', rawStatus: 'accepted', requestedByMe: true, canSend: true, sendBlockReason: null, canAccept: false,
  canDecline: false, canCancel: false, blockedByMe: false, blockedByThem: false, disappearingSeconds: 0,
  partner: { ...PARTNER, readReceipts: true, lastSeenAt: null }, messages: [MESSAGE], hasMore: false, pinned: null,
  partnerReadMessageId: 2, firstUnreadId: 3, pigeon: null,
};
const V1_USER = { id: 1, username: 'anna', email: null, avatarEmoji: 'pigeon', avatarColor: 'amber', locale: 'it' };

function oldServer() {
  const posted: Array<Record<string, unknown>> = [];
  const answer = (url: string, init?: RequestInit): Response => {
    if (url === '/api/home') return json(HOME);
    if (url === '/api/me') return json({ user: V1_USER });
    if (url === '/api/chats/1') return json(CHAT);
    if (url === '/api/chats/1/messages') {
      const { content } = JSON.parse(String(init?.body)) as { content: string };
      posted.push({ content });
      return json({ message: { ...MESSAGE, id: 3 + posted.length, userId: 1, content, replyTo: null, replyToId: null } }, 201);
    }
    if (url === '/api/chats/1/read') return json({ ok: true });
    return json({ error: { code: 'common.not_found', message: 'Not found' } }, 404);
  };
  const api = createApi({ baseUrl: '', onSession: () => undefined, fetch: (async (url: string, init?: RequestInit) => answer(url, init)) as typeof fetch });
  api.setSession({ user: ME, accessToken: 'a', refreshToken: 'r' } as unknown as Session);
  return { api, posted };
}

test('with a version 1 server: home, chat, reading, sending and receiving work', async () => {
  const { api, posted } = oldServer();
  const store = new Store();
  const sync = new Sync({
    api, db: memoryDb(), files: noFiles, store, realtime: { getActiveFocus: () => null }, vault: { clear: async () => undefined },
    buildForm: async () => new FormData(), saveDelayMs: 1,
  });
  await sync.start(ME);
  sync.handle({ type: 'ws:connected' });
  sync.openChat(1);
  await until(() => store.getHome().loaded && store.getChat(1).synced, 'loaded');
  assert.equal(store.getHome().error, null);
  const row = store.getConversation(1)!;
  assert.deepEqual([row.kind, chatTitle(row), row.settings], ['direct', 'bruno', { mutedUntil: null, archived: false, pinned: false }]);
  assert.equal(store.getHome().incoming[0].partner.username, 'bruno');
  assert.deepEqual([store.getChat(1).info?.kind, store.getChat(1).info?.members], ['direct', []]);
  assert.deepEqual(store.getMessages(1).map((m) => [m.authorKind, m.replyTo?.mediaKind]), [['user', null]]);

  sync.send(1, { content: 'hey' });
  await until(() => store.getMessages(1).at(-1)?.content === 'hey' && store.getMessages(1).at(-1)?.pending === null, 'sent');
  sync.markRead(1);
  sync.handle(fullEvent({ type: 'message:new', chatId: 1, message: { ...MESSAGE, id: 9, userId: null, content: 'coo' } } as never));
  await until(() => store.getMessages(1).at(-1)?.id === 9, 'received');
  assert.equal(store.getMessages(1).at(-1)?.authorKind, 'pigeon');
  assert.equal(store.getConversation(1)?.unread, 1);

  // Version 1 would deliver a postcard at once, as a plain message.
  sync.send(1, { content: 'from the sea', postcard: { design: 'sea', flightSeconds: 600 } });
  await until(() => store.getMessages(1).at(-1)?.pending?.state === 'failed', 'refused');
  assert.equal(store.getMessages(1).at(-1)?.pending?.errorCode, 'common.unsupported');
  assert.deepEqual(posted, [{ content: 'hey' }]);
  await sync.stop(false);
});

test('a feature the server does not have gets its own error, and hits and people are complete', async () => {
  const { api } = oldServer();
  await assert.rejects(api.request('/api/secret'), { code: 'common.unsupported', status: 404 });
  const { user } = await api.request<{ user: object }>('/api/me');
  assert.deepEqual([(user as { displayName: null }).displayName, api.isOldServer()], [null, true]);
});
