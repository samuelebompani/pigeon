import pg from 'pg';
import { config } from './config';
import { SCHEMA_SQL } from './schema';
import { MIGRATION_002 } from './migrations/002_pigeon2';
import { MIGRATION_003 } from './migrations/003_indexes';
import { MIGRATION_004 } from './migrations/004_kept_looks';
import { MIGRATION_005 } from './migrations/005_thumb_bytes';
import { MIGRATION_006 } from './migrations/006_revoked_sessions';
import { MIGRATION_007 } from './migrations/007_server_samples';
import { MIGRATION_008 } from './migrations/008_small_things';

// Applied once, in order. Never edit a migration that has been deployed: add a new one.
const MIGRATIONS: Array<{ id: number; sql: string }> = [
  { id: 2, sql: MIGRATION_002 },
  { id: 3, sql: MIGRATION_003 },
  { id: 4, sql: MIGRATION_004 },
  { id: 5, sql: MIGRATION_005 },
  { id: 6, sql: MIGRATION_006 },
  { id: 7, sql: MIGRATION_007 },
  { id: 8, sql: MIGRATION_008 },
];

// Return timestamps as JS Date objects (and BIGINT ids as numbers, safe here).
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
// A connection lost inside a transaction also emits 'error' on the client itself, and nobody listening would end the
// process. The query that was running fails anyway, so the caller finds out.
pool.on('connect', (client) => client.on('error', () => undefined));

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}

export async function exec(text: string, params: unknown[] = []): Promise<pg.QueryResult> {
  return pool.query(text, params);
}

export async function one<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

const TX_ATTEMPTS = 5;

/** Runs `fn` again when Postgres picks it to break a deadlock, so it must have no effects outside of the database. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await runTx(fn);
    } catch (err) {
      if ((err as { code?: string }).code !== '40P01' || attempt === TX_ATTEMPTS) throw err;
    }
  }
}

async function runTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function initDb(): Promise<void> {
  await tx(async (client) => {
    // Serialises concurrent boots (a deploy briefly overlapping the old container).
    await client.query('SELECT pg_advisory_xact_lock(724001)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    const { rows } = await client.query<{ id: number }>('SELECT id FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.id));
    // The v1 schema is only the starting point: replaying it later would fight newer migrations.
    if (applied.size === 0) await client.query(SCHEMA_SQL);
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
    }
  });
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

export function toIsoRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
