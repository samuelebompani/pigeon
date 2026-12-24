import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatMember } from '@pigeon/shared';
import { memberActions, successorOf } from './logic';

const member = (id: number, role: string, day: number) =>
  ({ user: { id }, role, joinedAt: new Date(Date.UTC(2026, 0, day)).toISOString() }) as unknown as ChatMember;

test('the longest-serving admin takes over, otherwise the oldest member', () => {
  const people = [member(1, 'owner', 1), member(2, 'member', 2), member(3, 'admin', 4), member(4, 'admin', 3)];
  assert.equal(successorOf(people, 1)?.user.id, 4);
  assert.equal(successorOf(people.filter((m) => m.role !== 'admin'), 1)?.user.id, 2);
  assert.equal(successorOf([member(1, 'owner', 1)], 1), null);
});

test('who may do what to whom', () => {
  assert.deepEqual(memberActions('owner', 'member', false), ['promote', 'transfer', 'remove']);
  assert.deepEqual(memberActions('owner', 'admin', false), ['demote', 'transfer', 'remove']);
  assert.deepEqual(memberActions('admin', 'member', false), ['remove']);
  assert.deepEqual(memberActions('admin', 'admin', false), []);
  assert.deepEqual(memberActions('admin', 'owner', false), []);
  assert.deepEqual(memberActions('member', 'member', false), []);
  assert.deepEqual(memberActions('owner', 'owner', true), []);
});
