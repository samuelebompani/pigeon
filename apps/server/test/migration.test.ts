// Upgrades a populated v1 database and proves nothing a user cares about is lost.
// Runs in its own schema, recreated every time: TEST_DATABASE_URL=postgres://... npm run test:migration
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { SCHEMA_SQL } from '../src/schema';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to a throwaway database');
const SCHEMA = 'migration_test';
const schemaUrl = `${url}?options=-c%20search_path%3D${SCHEMA}`;
process.env.DATABASE_URL = schemaUrl;

const raw = new pg.Client({ connectionString: schemaUrl });
const TABLES = ['users', 'refresh_tokens', 'chats', 'messages', 'message_reactions', 'chat_reads', 'chat_pins',
  'message_bookmarks', 'media', 'pigeons', 'pigeon_registry', 'dovecote', 'push_tokens', 'recovery_codes'];
const snapshot: Record<string, string[]> = {};
const columns: Record<string, string[]> = {};
let db: typeof import('../src/db');
let auth: typeof import('../src/auth');

async function dump(table: string): Promise<string[]> {
  // Compare only the v1 columns: v2 may add new ones but must not change these.
  const cols = columns[table].map((c) => `"${c}"`).join(', ');
  const { rows } = await raw.query(`SELECT to_jsonb(t)::text AS j FROM (SELECT ${cols} FROM ${table}) t ORDER BY 1`);
  return rows.map((r) => r.j as string);
}

before(async () => {
  auth = await import('../src/auth');
  db = await import('../src/db');
  await raw.connect();
  await raw.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
  await raw.query(SCHEMA_SQL);
  const hash = await auth.hashPassword('piccione-123');
  await raw.query(`INSERT INTO users (username, password_hash, is_admin, terms_version)
    SELECT 'user' || n, $1, n = 1, '2026-12-22' FROM generate_series(1, 4) n`, [hash]);
  await raw.query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (1, repeat('a', 64), NOW() + INTERVAL '20 days')`);
  await raw.query(`INSERT INTO chats (user_a_id, user_b_id, status, requested_by) VALUES
    (1, 2, 'accepted', 1), (1, 3, 'pending', 3), (2, 4, 'declined', 2), (3, 4, 'accepted', 4)`);
  await raw.query(`INSERT INTO media (user_id, kind, mime, size_bytes, duration_ms, storage_key) VALUES (1, 'voice', 'audio/webm', 9, 1200, repeat('b', 48))`);
  // More than the old 2000-message cap, so history trimming would be noticed.
  await raw.query(`INSERT INTO messages (chat_id, user_id, content) SELECT 1, 1 + n % 2, 'msg ' || n FROM generate_series(1, 2500) n`);
  await raw.query(`INSERT INTO messages (chat_id, user_id, content, created_at) VALUES (1, NULL, 'coo.', NOW() - INTERVAL '5 days'), (1, NULL, 'nom', NOW())`);
  await raw.query(`INSERT INTO messages (chat_id, user_id, sticker) VALUES (4, 3, 'flies-around')`);
  await raw.query(`INSERT INTO messages (chat_id, user_id, media_id) VALUES (1, 1, 1)`);
  await raw.query(`INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (1, 2, '🐦')`);
  await raw.query(`INSERT INTO chat_reads (chat_id, user_id, last_read_message_id) VALUES (1, 2, 1800)`);
  await raw.query(`INSERT INTO chat_pins (chat_id, message_id, pinned_by) VALUES (1, 5, 1)`);
  await raw.query(`INSERT INTO message_bookmarks (user_id, message_id) VALUES (1, 7)`);
  await raw.query(`INSERT INTO pigeons (chat_id, status, requested_by, name, personality, color, accessories, stage, hunger)
    VALUES (1, 'active', 1, 'Zabaione', 'dramatic', 'rosa', 'crown,scarf', 'elder', 65), (4, 'active', 3, 'Gnocchi', 'lazy', 'nero', NULL, 'baby', 10)`);
  await raw.query(`INSERT INTO dovecote (name, personality) VALUES ('Orazio', 'grumpy')`);
  await raw.query(SCHEMA_SQL); // v1 replays its schema on every boot, which backfills the registry
  for (const table of TABLES) {
    const res = await raw.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = '${SCHEMA}' AND table_name = $1 ORDER BY 1`, [table]);
    assert.ok(res.rows.length > 0, `${table} not found`);
    columns[table] = res.rows.map((r) => r.column_name as string);
    snapshot[table] = await dump(table);
  }
  // Two servers booting at once must not run the migration twice.
  await Promise.all([db.initDb(), db.initDb()]);
});

after(async () => {
  await raw.end();
  await db.pool.end();
});

for (const table of TABLES) {
  test(`v1 data in ${table} is unchanged`, async () => {
    assert.ok(snapshot[table].length > 0 || ['push_tokens', 'recovery_codes'].includes(table));
    assert.deepEqual(await dump(table), snapshot[table]);
  });
}

test('existing passwords still log in', async () => {
  const { rows } = await raw.query('SELECT password_hash FROM users WHERE id = 1');
  assert.equal(await auth.verifyPassword('piccione-123', rows[0].password_hash), true);
});

test('every chat gets exactly its two members', async () => {
  const { rows } = await raw.query('SELECT chat_id, array_agg(user_id ORDER BY user_id) AS u FROM chat_members GROUP BY 1 ORDER BY 1');
  assert.deepEqual(rows.map((r) => r.u), [[1, 2], [1, 3], [2, 4], [3, 4]]);
});

test('coos are attributed to the pigeon and people to themselves', async () => {
  const { rows } = await raw.query('SELECT author_kind, COUNT(*)::int AS n FROM messages GROUP BY 1 ORDER BY 1');
  assert.deepEqual(rows, [{ author_kind: 'pigeon', n: 2 }, { author_kind: 'user', n: 2502 }]);
});

test('long friendships start with pigeon experience, capped', async () => {
  const { rows } = await raw.query('SELECT name, xp FROM pigeons ORDER BY id');
  assert.deepEqual(rows, [{ name: 'Zabaione', xp: 600 }, { name: 'Gnocchi', xp: 1 }]);
});

test('direct pairs stay unique while secret chats and groups are allowed', async () => {
  await assert.rejects(raw.query(`INSERT INTO chats (user_a_id, user_b_id, requested_by) VALUES (1, 2, 1)`));
  await raw.query(`INSERT INTO chats (user_a_id, user_b_id, requested_by, kind) VALUES (1, 2, 1, 'secret')`);
  await raw.query(`INSERT INTO chats (requested_by, kind, title, status) VALUES (4, 'group', 'Piccionaia', 'accepted')`);
  await raw.query(`INSERT INTO pigeons (chat_id, status, requested_by, name)
    SELECT id, 'active', 4, 'Cannolo' FROM chats WHERE kind = 'group'`);
  await raw.query('DELETE FROM users WHERE id = 4');
  const { rows } = await raw.query(`SELECT title FROM chats WHERE kind = 'group'`);
  assert.deepEqual(rows, [{ title: 'Piccionaia' }], 'a group outlives its creator');
  const pigeon = await raw.query(`SELECT requested_by FROM pigeons WHERE name = 'Cannolo'`);
  assert.deepEqual(pigeon.rows, [{ requested_by: null }], 'and so does its pigeon');
});

test('booting again is a no-op', async () => {
  const count = async () => (await raw.query('SELECT COUNT(*)::int AS n FROM messages')).rows[0].n;
  const n = await count();
  await db.initDb();
  assert.equal(await count(), n);
});
