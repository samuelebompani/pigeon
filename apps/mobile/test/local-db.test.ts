import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryDb, resilientDb } from '../src/data/local-db';
import { isCorrupt } from '../src/data/open-db';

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

test('read() tells an empty answer from a failed one, and tries a closed database again', async () => {
  let broken = true;
  const disk = memoryDb();
  const db = resilientDb(async () => { if (broken) throw new Error('disk full'); return disk; });
  assert.deepEqual(await db.read('owner'), { read: false, value: null });
  broken = false;
  assert.deepEqual(await db.read('owner'), { read: true, value: null });
  await db.set('owner', 1);
  assert.equal(await disk.get('owner'), 1);
  const failing = resilientDb(async () => ({ ...memoryDb(), read: async () => { throw new Error('I/O'); } }));
  assert.equal((await failing.read('owner')).read, false);
});

test('only a file SQLite calls damaged may be deleted', () => {
  const says = (text: string) => isCorrupt(new Error(text));
  assert.ok(says("Call to function 'NativeDatabase.execAsync' has been rejected. Error code 26: file is not a database"));
  assert.ok(says('Error code 11: database disk image is malformed') && says('Error code 267: database disk image is malformed'));
  for (const text of ['Error code 13: database or disk is full', 'Error code 5: database is locked', 'Error code 10: disk I/O error',
    'Could not open database /data/pigeon-cache.db.', '']) assert.equal(says(text), false, text);
});
