import type pg from 'pg';
import {
  currentHunger,
  FEED_MSG_MIN_GAP_S,
  hungerAfterFeed,
  hungerBand,
  MESSAGES_PER_CHAT_MAX,
  normalisePigeonStyle,
  PIGEON_REQUEST_TTL_DAYS,
  PIGEON_MSG_RETENTION_DAYS,
  PIGEON_MSGS_PER_DAY,
  PIGEON_MSGS_PER_HOUR,
  PIGEON_START_HUNGER,
  pickFedPhrase,
  pickSpeechPhrase,
  pigeonStage,
  speakGapSeconds,
} from '@pigeon/shared';
import { exec, query, tx } from './db';
import { conflict } from './errors';
import {
  fetchMessageById,
  getChatForUser,
  isBlockedBetween,
  type ChatRow,
  type DovecoteRow,
  type PigeonRow,
} from './chat-service';
import { ensureDovecote, releasePigeonToDovecote } from './dovecote';
import {
  ensureDovecoteRegistry,
  markRegistry,
  setDovecoteRegistry,
  syncRegistryStyle,
} from './pigeon-registry';
import { emitMessageNew, emitMessageRemoved, emitPigeon, emitPinned } from './events';
import { notifyNewMessage, pigeonSenderLabel } from './notifications';
import { deleteMediaFiles } from './media';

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

export async function requestPigeon(chatId: number, meId: number, poolId?: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  await ensureDovecote();
  try {
    await tx(async (client) => {
      const existing = await client.query('SELECT 1 FROM pigeon_requests WHERE chat_id = $1', [chat.id]);
      if ((existing.rowCount ?? 0) > 0) throw conflict('pigeon.conflict_exists');

      // Lock the chosen candidate (or a random one) so two chats cannot reserve the same bird.
      const candidateRes = poolId !== undefined
        ? await client.query<DovecoteRow>(
            'SELECT * FROM dovecote WHERE id = $1 AND reserved_chat_id IS NULL FOR UPDATE',
            [poolId],
          )
        : await client.query<DovecoteRow>(
            'SELECT * FROM dovecote WHERE reserved_chat_id IS NULL ORDER BY random() LIMIT 1 FOR UPDATE',
          );
      const candidate = candidateRes.rows[0];
      if (!candidate) throw conflict('pigeon.conflict_no_candidate');

      await client.query(
        'UPDATE dovecote SET reserved_chat_id = $1, reserved_at = NOW() WHERE id = $2',
        [chat.id, candidate.id],
      );
      const registryId = await ensureDovecoteRegistry(client, candidate);
      await markRegistry(client, registryId, { status: 'reserved', chatId: chat.id });
      await client.query(
        'INSERT INTO pigeon_requests (chat_id, dovecote_id, requested_by) VALUES ($1, $2, $3)',
        [chat.id, candidate.id, meId],
      );
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('pigeon.conflict_exists');
    throw err;
  }
  await emitPigeon(chat);
}

export async function acceptPigeon(chatId: number, meId: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const { messageId, name } = await tx(async (client) => {
    const requestRes = await client.query<{ dovecote_id: number; requested_by: number }>(
      'SELECT dovecote_id, requested_by FROM pigeon_requests WHERE chat_id = $1 FOR UPDATE',
      [chat.id],
    );
    const request = requestRes.rows[0];
    if (!request) throw conflict('pigeon.conflict_no_request_accept');
    if (request.requested_by === meId) throw conflict('pigeon.conflict_own_request_accept');

    const pigeon = await lockPigeon(client, chat.id);
    const candidateRes = await client.query<DovecoteRow>(
      'SELECT * FROM dovecote WHERE id = $1 FOR UPDATE',
      [request.dovecote_id],
    );
    const candidate = candidateRes.rows[0];
    if (!candidate) throw conflict('pigeon.conflict_no_candidate');
    const registryId = await ensureDovecoteRegistry(client, candidate);

    if (pigeon && pigeon.status === 'active') {
      // Swap: the old pigeon goes back to the shared pool, keeping its name, look and history.
      await releasePigeonToDovecote(client, pigeon);
      await client.query(
        `UPDATE pigeons
            SET requested_by = $1, name = $2, personality = $3, color = $4, eyes = $5,
                food = $6, accessories = $7, stage = $8, hunger = $9,
                hunger_updated_at = NOW(), last_spoke_at = NOW(), registry_id = $10
          WHERE id = $11`,
        [
          request.requested_by,
          candidate.name,
          candidate.personality,
          candidate.color,
          candidate.eyes,
          candidate.food,
          candidate.accessories,
          candidate.stage,
          PIGEON_START_HUNGER,
          registryId,
          pigeon.id,
        ],
      );
    } else {
      if (pigeon) await client.query('DELETE FROM pigeons WHERE id = $1', [pigeon.id]);
      await client.query(
        `INSERT INTO pigeons
           (chat_id, status, requested_by, name, personality, color, eyes, food, accessories,
            stage, hunger, hunger_updated_at, last_spoke_at, registry_id)
         VALUES ($1, 'active', $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW(), $11)`,
        [
          chat.id,
          request.requested_by,
          candidate.name,
          candidate.personality,
          candidate.color,
          candidate.eyes,
          candidate.food,
          candidate.accessories,
          candidate.stage,
          PIGEON_START_HUNGER,
          registryId,
        ],
      );
    }
    await markRegistry(client, registryId, { status: 'adopted', chatId: chat.id });
    await client.query('DELETE FROM dovecote WHERE id = $1', [candidate.id]);
    await client.query('DELETE FROM pigeon_requests WHERE chat_id = $1', [chat.id]);

    const id = await insertPigeonMessage(
      client,
      chat.id,
      pickSpeechPhrase(candidate.personality, 'content'),
    );
    return { messageId: id, name: candidate.name };
  });
  await ensureDovecote().catch((err) => console.warn('[dovecote] top-up failed:', (err as Error).message));
  await emitPigeon(chat);
  await emitMessageNew(chat, messageId);
  await pushPigeonMessage(chat, messageId, name, [meId]);
}

/** Releases a pending adoption/swap when a chat is blocked (or otherwise closed). */
export async function releasePendingPigeon(chatId: number): Promise<boolean> {
  return tx(async (client) => {
    const requestRes = await client.query<{ dovecote_id: number }>(
      'SELECT dovecote_id FROM pigeon_requests WHERE chat_id = $1 FOR UPDATE',
      [chatId],
    );
    const request = requestRes.rows[0];
    if (!request) return false;
    await setDovecoteRegistry(client, request.dovecote_id, { status: 'dovecote', chatId: null });
    await client.query(
      'UPDATE dovecote SET reserved_chat_id = NULL, reserved_at = NULL WHERE id = $1',
      [request.dovecote_id],
    );
    await client.query('DELETE FROM pigeon_requests WHERE chat_id = $1', [chatId]);
    return true;
  });
}

export async function cancelPigeon(chatId: number, meId: number, action: 'decline' | 'cancel'): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  await tx(async (client) => {
    const requestRes = await client.query<{ dovecote_id: number; requested_by: number }>(
      'SELECT dovecote_id, requested_by FROM pigeon_requests WHERE chat_id = $1 FOR UPDATE',
      [chat.id],
    );
    const request = requestRes.rows[0];
    if (!request) throw conflict('pigeon.conflict_no_pending');
    const mine = request.requested_by === meId;
    if (action === 'cancel' && !mine) throw conflict('pigeon.conflict_cancel_only_own');
    if (action === 'decline' && mine) throw conflict('pigeon.conflict_decline_only_other');
    await setDovecoteRegistry(client, request.dovecote_id, { status: 'dovecote', chatId: null });
    await client.query(
      'UPDATE dovecote SET reserved_chat_id = NULL, reserved_at = NULL WHERE id = $1',
      [request.dovecote_id],
    );
    await client.query('DELETE FROM pigeon_requests WHERE chat_id = $1', [chat.id]);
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
    const accessories = style.accessories.length > 0 ? style.accessories.join(',') : null;
    await client.query(
      'UPDATE pigeons SET color = $1, eyes = $2, food = $3, accessories = $4 WHERE id = $5',
      [style.color, style.eyes, style.food, accessories, pigeon.id],
    );
    await syncRegistryStyle(client, pigeon, {
      color: style.color,
      eyes: style.eyes,
      food: style.food,
      accessories,
    });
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
        ? speakGapSeconds(
            band,
            Math.floor(new Date(pigeon.last_spoke_at).getTime() / 1000),
            pigeon.personality,
            pigeonStage(pigeon.stage),
          )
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
      await pushPigeonMessage(chat, messageId, pigeon.name ?? 'Piccione', []);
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
export async function runMaintenance(nowMs = Date.now()): Promise<void> {
  // Keep the shared dovecote stocked and drop reservations whose request vanished.
  await ensureDovecote().catch((err) => console.warn('[dovecote] top-up failed:', (err as Error).message));
  await exec(
    `WITH released AS (
       UPDATE dovecote d
          SET reserved_chat_id = NULL, reserved_at = NULL
        WHERE d.reserved_chat_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM pigeon_requests r WHERE r.chat_id = d.reserved_chat_id)
       RETURNING d.registry_id
     )
     UPDATE pigeon_registry r
        SET status = 'dovecote', chat_id = NULL, updated_at = NOW()
       FROM released
      WHERE r.id = released.registry_id`,
  );
  // Abandoned requests expire so the reserved pigeon can be adopted by someone else.
  await exec(
    `WITH stale AS (
       DELETE FROM pigeon_requests
        WHERE created_at < NOW() - make_interval(days => $1::int)
        RETURNING dovecote_id
     ), released AS (
       UPDATE dovecote SET reserved_chat_id = NULL, reserved_at = NULL
        WHERE id IN (SELECT dovecote_id FROM stale)
       RETURNING registry_id
     )
     UPDATE pigeon_registry r
        SET status = 'dovecote', chat_id = NULL, updated_at = NOW()
       FROM released
      WHERE r.id = released.registry_id`,
    [PIGEON_REQUEST_TTL_DAYS],
  );
  // Reservations dropped by cascade (deleted pending chat) also free the registry row.
  await exec(
    `UPDATE pigeon_registry r
        SET status = 'dovecote', chat_id = NULL, updated_at = NOW()
      WHERE r.status = 'reserved'
        AND NOT EXISTS (
          SELECT 1 FROM dovecote d
           WHERE d.registry_id = r.id AND d.reserved_chat_id IS NOT NULL
        )`,
  );

  const cutoff = new Date(nowMs - PIGEON_MSG_RETENTION_DAYS * 86400_000);
  await exec('DELETE FROM messages WHERE user_id IS NULL AND created_at < $1', [cutoff]);
  await exec('DELETE FROM messages WHERE expired_at IS NOT NULL AND expired_at < $1', [cutoff]);
  await exec('DELETE FROM refresh_tokens WHERE expires_at < NOW()');

  // Data minimisation: drop one-time codes once used or expired, and stale push tokens.
  await exec("DELETE FROM recovery_codes WHERE created_at < NOW() - INTERVAL '365 days'");
  await exec("DELETE FROM email_codes WHERE created_at < NOW() - INTERVAL '1 day'");
  await exec("DELETE FROM push_tokens WHERE updated_at < NOW() - INTERVAL '365 days'");
  await exec("DELETE FROM contact_requests WHERE created_at < NOW() - INTERVAL '365 days'");

  // Voice notes no longer attached to any message: remove the rows and the files.
  const orphanMedia = await query<{ id: number; storage_key: string }>(
    `SELECT md.id, md.storage_key
       FROM media md
      WHERE md.created_at < NOW() - INTERVAL '1 day'
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.media_id = md.id)`,
  );
  if (orphanMedia.length > 0) {
    await deleteMediaFiles(orphanMedia.map((m) => m.storage_key));
    await exec('DELETE FROM media WHERE id = ANY($1::bigint[])', [orphanMedia.map((m) => m.id)]);
  }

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

