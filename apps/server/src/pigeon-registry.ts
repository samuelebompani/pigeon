import type pg from 'pg';
import type { DovecoteRow, PigeonRow } from './chat-service';

export type RegistryStatus = 'dovecote' | 'reserved' | 'adopted';

export type RegistryAttrs = {
  name: string;
  personality: string;
  color: string;
  eyes: string | null;
  food: string;
  accessories: string | null;
  stage: string;
  origin: string;
};

/** Creates a permanent registry row for a pigeon and returns its id. */
export async function insertRegistryPigeon(
  client: pg.PoolClient,
  attrs: RegistryAttrs,
  opts: {
    status: RegistryStatus;
    chatId?: number | null;
    origin?: string;
    adoptions?: number;
    createdAt?: Date | null;
    adoptedAt?: Date | null;
  },
): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO pigeon_registry
       (name, personality, color, eyes, food, accessories, stage, origin, status, chat_id,
        adoptions, created_at, adopted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12, NOW()), $13)
     RETURNING id`,
    [
      attrs.name,
      attrs.personality,
      attrs.color,
      attrs.eyes,
      attrs.food,
      attrs.accessories,
      attrs.stage,
      opts.origin ?? attrs.origin,
      opts.status,
      opts.chatId ?? null,
      opts.adoptions ?? 0,
      opts.createdAt ?? null,
      opts.adoptedAt ?? null,
    ],
  );
  return rows[0].id;
}

/** Updates the lifecycle state of a registered pigeon. */
export async function markRegistry(
  client: pg.PoolClient,
  registryId: number | null,
  patch: { status: RegistryStatus; chatId?: number | null; origin?: string },
): Promise<void> {
  if (registryId === null) return;
  if (patch.status === 'adopted') {
    await client.query(
      `UPDATE pigeon_registry
          SET status = 'adopted', chat_id = $2, origin = COALESCE($3, origin),
              adoptions = adoptions + 1, adopted_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [registryId, patch.chatId ?? null, patch.origin ?? null],
    );
  } else {
    await client.query(
      `UPDATE pigeon_registry
          SET status = $2, chat_id = $3, origin = COALESCE($4, origin), updated_at = NOW()
        WHERE id = $1`,
      [registryId, patch.status, patch.chatId ?? null, patch.origin ?? null],
    );
  }
}

/** Returns the registry id of a dovecote candidate, creating it if missing (old rows). */
export async function ensureDovecoteRegistry(client: pg.PoolClient, row: DovecoteRow): Promise<number> {
  if (row.registry_id !== null) return row.registry_id;
  const id = await insertRegistryPigeon(
    client,
    {
      name: row.name,
      personality: row.personality,
      color: row.color,
      eyes: row.eyes,
      food: row.food,
      accessories: row.accessories,
      stage: row.stage,
      origin: row.origin,
    },
    {
      status: row.reserved_chat_id !== null ? 'reserved' : 'dovecote',
      chatId: row.reserved_chat_id,
      createdAt: row.created_at,
    },
  );
  await client.query('UPDATE dovecote SET registry_id = $1 WHERE id = $2', [id, row.id]);
  return id;
}

/** Marks a pigeon coming back from a chat as available in the dovecote. */
export async function releaseRegistryPigeon(client: pg.PoolClient, pigeon: PigeonRow): Promise<number> {
  if (pigeon.registry_id !== null) {
    await markRegistry(client, pigeon.registry_id, { status: 'dovecote', chatId: null, origin: 'returned' });
    return pigeon.registry_id;
  }
  const id = await insertRegistryPigeon(
    client,
    {
      name: pigeon.name ?? 'Piccione',
      personality: pigeon.personality ?? 'chaotic',
      color: pigeon.color,
      eyes: pigeon.eyes,
      food: pigeon.food,
      accessories: pigeon.accessories,
      stage: pigeon.stage,
      origin: 'returned',
    },
    {
      status: 'dovecote',
      origin: 'returned',
      adoptions: 1,
      createdAt: pigeon.created_at,
      adoptedAt: pigeon.created_at,
    },
  );
  await client.query('UPDATE pigeons SET registry_id = $1 WHERE id = $2', [id, pigeon.id]);
  return id;
}

/** Ensures a live pigeon row has a matching registry entry (for legacy rows). */
export async function ensurePigeonRegistry(client: pg.PoolClient, pigeon: PigeonRow): Promise<number> {
  if (pigeon.registry_id !== null) return pigeon.registry_id;
  const id = await insertRegistryPigeon(
    client,
    {
      name: pigeon.name ?? 'Piccione',
      personality: pigeon.personality ?? 'chaotic',
      color: pigeon.color,
      eyes: pigeon.eyes,
      food: pigeon.food,
      accessories: pigeon.accessories,
      stage: pigeon.stage,
      origin: 'wild',
    },
    {
      status: 'adopted',
      chatId: pigeon.chat_id,
      adoptions: 1,
      createdAt: pigeon.created_at,
      adoptedAt: pigeon.created_at,
    },
  );
  await client.query('UPDATE pigeons SET registry_id = $1 WHERE id = $2', [id, pigeon.id]);
  return id;
}

/** Moves a dovecote candidate's registry entry between dovecote / reserved / adopted. */
export async function setDovecoteRegistry(
  client: pg.PoolClient,
  dovecoteId: number,
  patch: { status: RegistryStatus; chatId?: number | null },
): Promise<number | null> {
  const { rows } = await client.query<DovecoteRow>('SELECT * FROM dovecote WHERE id = $1 FOR UPDATE', [dovecoteId]);
  const row = rows[0];
  if (!row) return null;
  const id = await ensureDovecoteRegistry(client, row);
  await markRegistry(client, id, patch);
  return id;
}

/** Keeps the registry's snapshot of a pigeon's look in sync with style edits. */
export async function syncRegistryStyle(
  client: pg.PoolClient,
  pigeon: PigeonRow,
  style: { color: string; eyes: string | null; food: string; accessories: string | null },
): Promise<void> {
  const id = await ensurePigeonRegistry(client, pigeon);
  await client.query(
    `UPDATE pigeon_registry
        SET color = $2, eyes = $3, food = $4, accessories = $5, updated_at = NOW()
      WHERE id = $1`,
    [id, style.color, style.eyes, style.food, style.accessories],
  );
}

export async function syncRegistryName(client: pg.PoolClient, pigeon: PigeonRow, name: string): Promise<void> {
  const id = await ensurePigeonRegistry(client, pigeon);
  await client.query('UPDATE pigeon_registry SET name = $2, updated_at = NOW() WHERE id = $1', [id, name]);
}
