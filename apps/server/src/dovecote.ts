import type pg from 'pg';
import {
  DOVECOTE_SIZE,
  PIGEON_ACCESSORY_ZONES,
  PIGEON_COLORS,
  PIGEON_EYE_COLORS,
  PIGEON_FOODS,
  randomPigeonName,
  randomPigeonPersonality,
  type DovecotePigeon,
  type PigeonLifeStage,
} from '@pigeon/shared';
import { query, tx } from './db';
import { dovecotePayload, type DovecoteRow, type PigeonRow } from './chat-service';

// Arbitrary but stable key: only one process fills the dovecote at a time.
const DOVECOTE_LOCK = 918_273_645;

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length) % list.length];
}

/** Mostly young birds, with the occasional chick or elder. Fixed for life. */
function randomStage(): PigeonLifeStage {
  const roll = Math.random();
  if (roll < 0.22) return 'baby';
  if (roll < 0.55) return 'young';
  if (roll < 0.82) return 'adult';
  return 'elder';
}

function randomCandidate(takenNames: Set<string>) {
  let name = randomPigeonName();
  for (let attempt = 0; attempt < 8 && takenNames.has(name); attempt += 1) {
    name = randomPigeonName();
  }
  const accessories: string[] = [];
  for (const options of Object.values(PIGEON_ACCESSORY_ZONES)) {
    if (Math.random() < 0.16) accessories.push(pick(options));
  }
  return {
    name,
    personality: randomPigeonPersonality(),
    color: pick(PIGEON_COLORS),
    eyes: Math.random() < 0.5 ? null : pick(PIGEON_EYE_COLORS),
    food: pick(PIGEON_FOODS),
    accessories: accessories.length > 0 ? accessories.join(',') : null,
    stage: randomStage(),
  };
}

/** Tops the shared dovecote up to its target size. Safe to call often. */
export async function ensureDovecote(): Promise<void> {
  await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [DOVECOTE_LOCK]);
    const available = await client.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM dovecote WHERE reserved_chat_id IS NULL',
    );
    let missing = DOVECOTE_SIZE - available.rows[0].n;
    if (missing <= 0) return;
    const names = new Set(
      (await client.query<{ name: string }>('SELECT name FROM dovecote')).rows.map((row) => row.name),
    );
    while (missing > 0) {
      const candidate = randomCandidate(names);
      names.add(candidate.name);
      await client.query(
        `INSERT INTO dovecote (name, personality, color, eyes, food, accessories, stage)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          candidate.name,
          candidate.personality,
          candidate.color,
          candidate.eyes,
          candidate.food,
          candidate.accessories,
          candidate.stage,
        ],
      );
      missing -= 1;
    }
  });
}

/** Everyone's dovecote: pigeons currently up for adoption, oldest arrival first. */
export async function listDovecote(): Promise<DovecotePigeon[]> {
  await ensureDovecote();
  const rows = await query<DovecoteRow>(
    'SELECT * FROM dovecote WHERE reserved_chat_id IS NULL ORDER BY created_at ASC, id ASC',
  );
  return rows.map(dovecotePayload);
}

/** Puts a pigeon leaving a chat back into the shared dovecote, keeping its life history. */
export async function releasePigeonToDovecote(client: pg.PoolClient, pigeon: PigeonRow): Promise<void> {
  await client.query(
    `INSERT INTO dovecote (name, personality, color, eyes, food, accessories, stage, origin)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'returned')`,
    [
      pigeon.name ?? randomPigeonName(),
      pigeon.personality ?? randomPigeonPersonality(),
      pigeon.color,
      pigeon.eyes,
      pigeon.food,
      pigeon.accessories,
      pigeon.stage,
    ],
  );
}
