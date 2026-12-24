import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryDb, resilientDb } from '../src/data/local-db';

test('save() is true only when the real store has it', async () => {
  const good = resilientDb(async () => memoryDb());
  assert.equal(await good.save('a', 1), true);
  assert.equal(await good.get('a'), 1);

  const full = resilientDb(async () => ({ ...memoryDb(), save: async () => { throw new Error('disk full'); } }));
  assert.equal(await full.save('a', 1), false);

  // No store at all: it works from memory and says so.
  const none = resilientDb(async () => { throw new Error('private mode'); });
  assert.equal(await none.save('a', 1), false);
  assert.equal(await none.get('a'), 1);
});
