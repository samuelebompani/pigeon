import type pg from 'pg';
import {
  currentHunger,
  FEED_MSG_MIN_GAP_S,
  hungerAfterFeed,
  hungerBand,
  MESSAGES_PER_CHAT_MAX,
  normalisePigeonStyle,
  PIGEON_MSG_RETENTION_DAYS,
  PIGEON_MSGS_PER_DAY,
  PIGEON_MSGS_PER_HOUR,
  PIGEON_START_HUNGER,
  pickFedPhrase,
  pickSpeechPhrase,
  randomPigeonName,
  randomPigeonPersonality,
  speakGapSeconds,
} from '@pigeon/shared';
import { exec, query, tx } from './db';
import { conflict } from './errors';
import {
  fetchMessageById,
  getChatForUser,
  isBlockedBetween,
  type ChatRow,
  type PigeonRow,
} from './chat-service';
import { emitMessageNew, emitMessageRemoved, emitPigeon, emitPinned } from './events';
import { notifyNewMessage, pigeonSenderLabel } from './notifications';

async function requirePigeonChat(chatId: number, meId: number): Promise<ChatRow> {
  const { chat } = await getChatForUser(chatId, meId);
  if (chat.status !== 'accepted') throw conflict('chat.not_accepted');
  if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) throw conflict('chat.blocked');
  return chat;
}

async function insertPigeonMessage(client: pg.PoolClient, chatId: number, content: string): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, content, expires_at)
     VALUES ($1, NULL, $2,
       CASE WHEN (SELECT disappearing_seconds FROM chats WHERE id = $1) > 0
            THEN NOW() + make_interval(secs => (SELECT disappearing_seconds FROM chats WHERE id = $1))
            ELSE NULL END)
     RETURNING id`,
    [chatId, content],
  );
  return rows[0].id;
}

async function lockPigeon(client: pg.PoolClient, chatId: number): Promise<PigeonRow | null> {
  const { rows } = await client.query<PigeonRow>('SELECT * FROM pigeons WHERE chat_id = $1 FOR UPDATE', [chatId]);
  return rows[0] ?? null;
}

async function pigeonMessageCountSince(chatId: number, sinceMs: number): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM messages
      WHERE chat_id = $1 AND user_id IS NULL
        AND created_at >= $2`,
    [chatId, new Date(sinceMs)],
  );
  return rows[0]?.n ?? 0;
}

async function pushPigeonMessage(chat: ChatRow, messageId: number, label: string, excludeUserIds: number[]) {
  const message = await fetchMessageById(messageId, 0);
  if (!message) return;
  await notifyNewMessage(chat, message, { senderLabel: label, excludeUserIds });
}

export async function requestPigeon(chatId: number, meId: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  try {
    await exec(
      `INSERT INTO pigeons (chat_id, status, requested_by, hunger, hunger_updated_at)
       VALUES ($1, 'pending', $2, $3, NOW())`,
      [chat.id, meId, PIGEON_START_HUNGER],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('pigeon.conflict_exists');
    throw err;
  }
  await emitPigeon(chat);
}

export async function acceptPigeon(chatId: number, meId: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const name = randomPigeonName();
  const personality = randomPigeonPersonality();
  const { messageId } = await tx(async (client) => {
    const pigeon = await lockPigeon(client, chat.id);
    if (!pigeon || pigeon.status !== 'pending') throw conflict('pigeon.conflict_no_request_accept');
    if (pigeon.requested_by === meId) throw conflict('pigeon.conflict_own_request_accept');
    await client.query(
      `UPDATE pigeons
          SET status = 'active', name = $1, personality = $2, hunger = $3,
              hunger_updated_at = NOW(), last_spoke_at = NOW()
        WHERE id = $4`,
      [name, personality, PIGEON_START_HUNGER, pigeon.id],
    );
    const id = await insertPigeonMessage(client, chat.id, pickSpeechPhrase(personality, 'content'));
    return { messageId: id };
  });
  await emitPigeon(chat);
  await emitMessageNew(chat, messageId);
  await pushPigeonMessage(chat, messageId, name, [meId]);
}

export async function cancelPigeon(chatId: number, meId: number, action: 'decline' | 'cancel'): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  await tx(async (client) => {
    const pigeon = await lockPigeon(client, chat.id);
    if (!pigeon || pigeon.status !== 'pending') throw conflict('pigeon.conflict_no_pending');
    const mine = pigeon.requested_by === meId;
    if (action === 'cancel' && !mine) throw conflict('pigeon.conflict_cancel_only_own');
    if (action === 'decline' && mine) throw conflict('pigeon.conflict_decline_only_other');
    await client.query('DELETE FROM pigeons WHERE id = $1', [pigeon.id]);
  });
  await emitPigeon(chat);
}

export async function feedPigeon(chatId: number, meId: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const nowMs = Date.now();
  let insertedId: number | null = null;
  await tx(async (client) => {
    const pigeon = await lockPigeon(client, chat.id);
    if (!pigeon || pigeon.status !== 'active') throw conflict('pigeon.conflict_no_active_feed');
    const newHunger = hungerAfterFeed(currentHunger(pigeon.hunger, pigeon.hunger_updated_at, nowMs));
    const previousSpokeMs = pigeon.last_spoke_at ? new Date(pigeon.last_spoke_at).getTime() : null;
    await client.query(
      'UPDATE pigeons SET hunger = $1, hunger_updated_at = NOW(), last_spoke_at = NOW() WHERE id = $2',
      [newHunger, pigeon.id],
    );
    const tooSoon = previousSpokeMs !== null && nowMs - previousSpokeMs < FEED_MSG_MIN_GAP_S * 1000;
    const atHourlyCap = (await pigeonMessageCountSince(chat.id, nowMs - 3600_000)) >= PIGEON_MSGS_PER_HOUR;
    const atDailyCap = (await pigeonMessageCountSince(chat.id, nowMs - 86400_000)) >= PIGEON_MSGS_PER_DAY;
    if (!tooSoon && !atHourlyCap && !atDailyCap) {
      insertedId = await insertPigeonMessage(client, chat.id, pickFedPhrase(pigeon.personality ?? 'chaotic'));
    }
  });
  await emitPigeon(chat);
  if (insertedId !== null) {
    await emitMessageNew(chat, insertedId);
    await pushPigeonMessage(chat, insertedId, await pigeonSenderLabel(chat), [meId]);
  }
}

export async function stylePigeon(chatId: number, meId: number, input: Record<string, unknown>): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const style = normalisePigeonStyle(input);
  await tx(async (client) => {
    const pigeon = await lockPigeon(client, chat.id);
    if (!pigeon || pigeon.status !== 'active') throw conflict('pigeon.conflict_no_active_style');
    await client.query(
      'UPDATE pigeons SET color = $1, eyes = $2, food = $3, accessories = $4 WHERE id = $5',
      [
        style.color,
        style.eyes,
        style.food,
        style.accessories.length > 0 ? style.accessories.join(',') : null,
        pigeon.id,
      ],
    );
  });
  await emitPigeon(chat);
}

// --- Background ticks ---------------------------------------------------------

/** Lets hungry pigeons coo. Runs every ~20s; the conditional UPDATE prevents double coos. */
export async function runPigeonSpeakTick(nowMs = Date.now()): Promise<void> {
  const pigeons = await query<PigeonRow>("SELECT * FROM pigeons WHERE status = 'active'");
  for (const pigeon of pigeons) {
    try {
      const hunger = currentHunger(pigeon.hunger, pigeon.hunger_updated_at, nowMs);
      const band = hungerBand(hunger);
      const gapSeconds = pigeon.last_spoke_at
        ? speakGapSeconds(band, Math.floor(new Date(pigeon.last_spoke_at).getTime() / 1000), pigeon.personality)
        : 0;
      if (pigeon.last_spoke_at) {
        const lastMs = new Date(pigeon.last_spoke_at).getTime();
        if (nowMs - lastMs < gapSeconds * 1000) continue;
      }
      if ((await pigeonMessageCountSince(pigeon.chat_id, nowMs - 3600_000)) >= PIGEON_MSGS_PER_HOUR) continue;
      if ((await pigeonMessageCountSince(pigeon.chat_id, nowMs - 86400_000)) >= PIGEON_MSGS_PER_DAY) continue;

      // Atomic claim: only one process/tick can win the coo. The gap condition is
      // re-checked by the database so microsecond timestamps and races are handled.
      const updated = await exec(
        `WITH candidate AS (
           SELECT id FROM pigeons
            WHERE id = $2 AND status = 'active'
              AND (last_spoke_at IS NULL OR NOW() - last_spoke_at >= make_interval(secs => $3))
            FOR UPDATE SKIP LOCKED
         )
         UPDATE pigeons p
            SET last_spoke_at = NOW(), hunger = $1, hunger_updated_at = NOW()
           FROM candidate c
          WHERE p.id = c.id
         RETURNING p.id`,
        [hunger, pigeon.id, gapSeconds],
      );
      if (updated.rowCount !== 1) continue;

      const { chat } = await getChatForUser(pigeon.chat_id, pigeon.requested_by);
      // Blocked chats stay quiet: no coos, no pushes, nothing piling up for later.
      if (await isBlockedBetween(chat.user_a_id, chat.user_b_id)) continue;
      const content = pickSpeechPhrase(pigeon.personality ?? 'chaotic', band);
      const inserted = await exec(
        `INSERT INTO messages (chat_id, user_id, content, expires_at)
         VALUES ($1, NULL, $2,
           CASE WHEN $3 > 0 THEN NOW() + make_interval(secs => $3) ELSE NULL END)
         RETURNING id`,
        [chat.id, content, chat.disappearing_seconds],
      );
      const messageId = inserted.rows[0].id as number;
      await emitMessageNew(chat, messageId);
      await pushPigeonMessage(chat, messageId, pigeon.name ?? 'Pip', []);
    } catch (err) {
      console.warn('[pigeon] speak tick failed for chat', pigeon.chat_id, (err as Error).message);
    }
  }
}

/** Flags messages whose disappearing timer elapsed and tells both clients to drop them. */
export async function runExpiryTick(): Promise<void> {
  const rows = await query<{ id: number; chat_id: number }>(
    `UPDATE messages
        SET expired_at = NOW(), content = ''
      WHERE expired_at IS NULL AND expires_at IS NOT NULL AND expires_at <= NOW()
      RETURNING id, chat_id`,
  );
  for (const row of rows) {
    const chats = await query<ChatRow>('SELECT * FROM chats WHERE id = $1', [row.chat_id]);
    if (!chats[0]) continue;
    emitMessageRemoved(chats[0], row.id);
    const unpinned = await query<{ chat_id: number }>(
      'DELETE FROM chat_pins WHERE message_id = $1 RETURNING chat_id',
      [row.id],
    );
    if (unpinned.length > 0) await emitPinned(chats[0]);
  }
}

/** Hourly housekeeping: old pigeon coos, old expired rows, 2000-message cap per chat. */
export async function runMaintenance(): Promise<void> {
  const cutoff = new Date(Date.now() - PIGEON_MSG_RETENTION_DAYS * 86400_000);
  await exec('DELETE FROM messages WHERE user_id IS NULL AND created_at < $1', [cutoff]);
  await exec('DELETE FROM messages WHERE expired_at IS NOT NULL AND expired_at < $1', [cutoff]);
  await exec('DELETE FROM refresh_tokens WHERE expires_at < NOW()');

  const chats = await query<{ chat_id: number; n: number }>(
    'SELECT chat_id, COUNT(*)::int AS n FROM messages GROUP BY chat_id HAVING COUNT(*) > $1',
    [MESSAGES_PER_CHAT_MAX],
  );
  for (const row of chats) {
    let excess = row.n - MESSAGES_PER_CHAT_MAX;
    const delPigeon = await exec(
      `DELETE FROM messages WHERE id IN (
         SELECT id FROM messages WHERE chat_id = $1 AND user_id IS NULL ORDER BY id ASC LIMIT $2
       )`,
      [row.chat_id, excess],
    );
    excess -= delPigeon.rowCount ?? 0;
    if (excess <= 0) continue;
    await exec(
      `DELETE FROM messages WHERE id IN (
         SELECT id FROM messages WHERE chat_id = $1 ORDER BY id ASC LIMIT $2
       )`,
      [row.chat_id, excess],
    );
  }
}

