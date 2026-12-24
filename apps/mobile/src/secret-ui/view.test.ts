import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SecretChatView } from '../secret/manager';
import { hasLetters, isRefused, groupChats, renamedNames, safeIso, trustOf } from './view';

const chat = (over: Partial<SecretChatView>): SecretChatView => ({
  chatId: 1, partner: { id: 2, username: 'leo', displayName: 'Leo' } as SecretChatView['partner'], status: 'open', createdAt: '2026-12-01T10:00:00Z',
  safetyNumber: null, verified: false, verifiedAs: null, renamedSinceVerified: false, keysChanged: false, unread: 0, missing: 0, unreadable: 0, last: null, ...over,
});

test('a hostile time never throws and shows nothing', () => {
  for (const ms of [Number.NaN, Infinity, -Infinity, 8.64e15, 8.64e15 + 1, -8.64e15, 0, -1, undefined as never, '1' as never]) assert.equal(safeIso(ms), '');
  assert.equal(safeIso(Date.UTC(2026, 11, 24)), '2026-12-24T00:00:00.000Z');
});

test('a plain verified mark needs the same name and the same keys', () => {
  assert.equal(trustOf(chat({})), 'unverified');
  assert.equal(trustOf(chat({ verified: true })), 'verified');
  assert.equal(trustOf(chat({ verified: true, renamedSinceVerified: true })), 'renamed');
  assert.equal(trustOf(chat({ verified: true, keysChanged: true })), 'changed');
});

test('two people with the same display name are told apart by username', () => {
  assert.deepEqual(renamedNames(chat({ verifiedAs: { name: 'Leone', username: 'leo' } })), { old: 'Leone', now: 'Leo' });
  assert.deepEqual(renamedNames(chat({ verifiedAs: { name: 'Leo', username: 'leo_old' } })), { old: '@leo_old', now: '@leo' });
});

test('requests come first and the latest arrival leads its group', () => {
  const last = (arrivedAt: number) => ({ id: 1, chatId: 1, mine: false, text: '', sentAt: 9e15, arrivedAt, state: 'received' as const });
  const groups = groupChats([
    chat({ chatId: 1, last: last(10) }), chat({ chatId: 2, status: 'closed' }), chat({ chatId: 3, last: last(20) }),
    chat({ chatId: 4, status: 'incoming' }), chat({ chatId: 5, status: 'outgoing' }),
  ]);
  assert.deepEqual(groups.map((g) => [g.group, g.chats.map((c) => c.chatId)]), [['incoming', [4]], ['open', [3, 1]], ['waiting', [5]], ['other', [2]]]);
});

test('a refused key is not shown as waiting, and blocking warns only when there are letters', () => {
  assert.equal(isRefused({ status: 'outgoing', keysChanged: true }), true);
  assert.equal(isRefused({ status: 'outgoing', keysChanged: false }), false);
  assert.equal(isRefused({ status: 'open', keysChanged: true }), false);
  const { id } = chat({}).partner;
  assert.equal(hasLetters([chat({ status: 'elsewhere' })], id), true);
  assert.equal(hasLetters([chat({ status: 'closed' })], id), false);
  assert.equal(hasLetters([chat({ status: 'open' })], id + 1), false);
  assert.equal(hasLetters([chat({ status: 'open' })], undefined), false);
});
