import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ConversationV2 } from '@pigeon/shared';
import { filterChats, isMentioned, matchChats, MUTE_FOREVER, muteUntil, parseLookup, pigeonMood, previewIcon, sealedNews, snippet } from './logic';

const chat = (id: number, over: object = {}) => ({
  chatId: id, kind: 'direct', partner: { id, username: `user${id}`, displayName: null }, group: null, unread: 0, pigeon: null,
  settings: { mutedUntil: null, archived: false, pinned: false }, ...over,
}) as unknown as ConversationV2;

test('sealed letters: counts what waits, and nothing of closed or outgoing chats', () => {
  assert.deepEqual(sealedNews([
    { status: 'open', unread: 2 }, { status: 'open', unread: 1 }, { status: 'incoming', unread: 0 }, { status: 'outgoing', unread: 0 }, { status: 'closed', unread: 4 },
  ]), { letters: 3, requests: 1 });
  assert.deepEqual(sealedNews([]), { letters: 0, requests: 0 });
});

test('filters keep archived chats out of everything but the archive', () => {
  const list = [
    chat(1), chat(2, { unread: 3 }), chat(3, { kind: 'group', partner: null, group: { title: 'Piazza' } }),
    chat(4, { unread: 1, settings: { mutedUntil: null, archived: true, pinned: false } }),
  ];
  const ids = (filter: Parameters<typeof filterChats>[1]) => filterChats(list, filter).map((c) => c.chatId);
  assert.deepEqual(ids('all'), [1, 2, 3]);
  assert.deepEqual(ids('unread'), [2]);
  assert.deepEqual(ids('groups'), [3]);
  assert.deepEqual(ids('archived'), [4]);
});

test('chats are found by name, username and pigeon, without accents', () => {
  const list = [
    chat(1, { partner: { id: 1, username: 'jose_92', displayName: 'José' } }),
    chat(2, { pigeon: { status: 'active', name: 'Briciola' } }), chat(3, { pigeon: { status: 'pending', name: 'Briciola' } }),
  ];
  assert.deepEqual(matchChats(list, 'jose').map((c) => c.chatId), [1]);
  assert.deepEqual(matchChats(list, '@JOSE_9').map((c) => c.chatId), [1]);
  assert.deepEqual(matchChats(list, 'bric').map((c) => c.chatId), [2]);
  assert.deepEqual(matchChats(list, '  '), []);
});

test('a mention counts only while it is unread', () => {
  const m = (userId: number, mentions: number[] = [], authorKind = 'user') => ({ userId, mentions, authorKind }) as never;
  assert.equal(isMentioned([m(2, [1]), m(2)], 2, 1), true);
  assert.equal(isMentioned([m(2, [1]), m(2)], 1, 1), false);
  assert.equal(isMentioned([m(2, [1]), m(1), m(2, [], 'system')], 1, 1), true, 'own and system messages are not unread');
  assert.equal(isMentioned([m(2, [1])], 0, 1), false);
});

test('the pigeon looks for crumbs, sleeps at night, and has a character', () => {
  const pigeon = { status: 'active' as const, hunger: 50, personality: 'chaotic' as never };
  assert.equal(pigeonMood(null, 12), null);
  assert.equal(pigeonMood({ ...pigeon, status: 'pending' }, 12)?.mood, 'pending');
  assert.equal(pigeonMood({ ...pigeon, hunger: 90 }, 2)?.pose, 'peck');
  assert.equal(pigeonMood(pigeon, 2)?.pose, 'sleep');
  assert.equal(pigeonMood(pigeon, 2, true)?.mood, 'away');
  assert.equal(pigeonMood({ ...pigeon, hunger: 5 }, 12)?.mood, 'happy');
  assert.equal(pigeonMood(pigeon, 12)?.pose, 'dance');
});

test('lookup understands names, personal links and group links', () => {
  assert.deepEqual(parseLookup(' @anna '), { kind: 'person', username: 'anna' });
  assert.deepEqual(parseLookup('https://x.it/invite/@anna_92'), { kind: 'person', username: 'anna_92' });
  assert.deepEqual(parseLookup('https://x.it/invite/%40anna'), { kind: 'person', username: 'anna' });
  assert.deepEqual(parseLookup('Entra: https://x.it/invite/AbC-12_3?x=1 ciao'), { kind: 'invite', code: 'AbC-12_3' });
  assert.equal(parseLookup('due parole'), null);
  assert.equal(parseLookup('https://x.it/invite/%E0%A4%A'), null);
});

test('snippet brings the match into sight', () => {
  assert.deepEqual(snippet('ciao mondo', 'MONDO'), { head: 'ciao ', match: 'mondo', tail: '' });
  const long = snippet(`${'parola '.repeat(20)}piccione vola`, 'piccione');
  assert.ok(long.head.startsWith('…') && long.head.length < 35);
  assert.equal(long.match, 'piccione');
  assert.deepEqual(snippet('ciao', 'x'), { head: 'ciao', match: '', tail: '' });
});

test('mute dates and preview icons', () => {
  assert.equal(muteUntil('eight', 0).getTime(), 8 * 3600_000);
  assert.equal(muteUntil('always'), MUTE_FOREVER);
  const none = { deletedAt: null, media: null, voice: null, poll: null, postcard: null, sticker: null };
  assert.equal(previewIcon(none), null);
  assert.equal(previewIcon({ ...none, media: { kind: 'image' } as never }), 'camera');
  assert.equal(previewIcon({ ...none, media: { kind: 'image' } as never, deletedAt: 'x' }), 'ban');
});
