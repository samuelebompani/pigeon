import type pg from 'pg';
import {
  currentHunger,
  FEED_MSG_MIN_GAP_S,
  FEED_XP_MIN_HUNGER,
  GAME_MAX_SCORE,
  GAME_MIN_GAP_S,
  gameXp,
  hungerAfterFeed,
  hungerBand,
  levelForXp,
  EVERYDAY_FOOD,
  isChristmas,
  isChristmasThing,
  lockedLook,
  lookKeys,
  pigeonStyleFromRow,
  normalisePigeonStyle,
  PET_COOLDOWN_S,
  PIGEON_NAME_MAX,
  PIGEON_REQUEST_TTL_DAYS,
  PIGEON_MSG_RETENTION_DAYS,
  PIGEON_START_HUNGER,
  pickFedPhrase,
  pickSpeechPhrase,
  pigeonStage,
  romeHour,
  sceneryLevel,
  speakGapSeconds,
  XP_REWARDS,
  type GameId,
  type PigeonPersonality,
} from '@pigeon/shared';
import { exec, pool, query, tx } from './db';
import { badRequest, conflict, forbidden, tooMany } from './errors';
import {
  fetchMessageById,
  getChatForUser,
  getChatRow,
  type ChatRow,
  type DovecoteRow,
  type PigeonRow,
} from './chat-service';
import { ensureDovecote, releasePigeonToDovecote } from './dovecote';
import {
  ensureDovecoteRegistry,
  markRegistry,
  setDovecoteRegistry,
  syncRegistryName,
  syncRegistryStyle,
} from './pigeon-registry';
import { emitMessageNew, emitMessageRemoved, emitPigeon, emitPinned, emitToChat } from './events';
import { notifyNewMessage, pigeonSenderLabel } from './notifications';
import { deleteMediaFiles } from './media';
import { releaseMedia } from './media-store';
import {
  addDiary,
  awayUntil,
  belowCooCaps,
  chatBlocked,
  emitProgress,
  insertPigeonMessage,
  insertSystemMessage,
  lockActivePigeon,
  pigeonName,
  publishActivity,
  recordActivity,
  runDiaryTick,
  type NestPigeonRow,
} from './progress';
import { runSecretMaintenance } from './secret';

async function requirePigeonChat(chatId: number, meId: number): Promise<ChatRow> {
  const { chat } = await getChatForUser(chatId, meId);
  if (chat.status !== 'accepted') throw conflict('chat.not_accepted');
  if (await chatBlocked(chat)) throw conflict('chat.blocked');
  return chat;
}

async function lockPigeon(client: pg.PoolClient, chatId: number): Promise<PigeonRow | null> {
  const { rows } = await client.query<PigeonRow>('SELECT * FROM pigeons WHERE chat_id = $1 FOR UPDATE', [chatId]);
  return rows[0] ?? null;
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
            'SELECT * FROM dovecote WHERE reserved_chat_id IS NULL ORDER BY random() LIMIT 1 FOR UPDATE SKIP LOCKED',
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
  const { messageIds, name } = await tx(async (client) => {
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
      // The one on its way with a card has to come home first.
      if (await awayUntil(client, chat.id)) throw conflict('pigeon.away');
      // Swap: the old pigeon goes back to the shared pool, keeping its name, look and history.
      await releasePigeonToDovecote(client, pigeon);
      await client.query(
        `UPDATE pigeons
            SET requested_by = $1, name = $2, personality = $3, color = $4, eyes = $5,
                food = $6, accessories = $7, stage = $8, hunger = $9,
                hunger_updated_at = NOW(), last_spoke_at = NOW(), registry_id = $10,
                kept = '{}'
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

    const personality = candidate.personality as PigeonPersonality;
    if (pigeon && pigeon.status === 'active') {
      await addDiary(client, chat.id, 'swapped', { pigeonName: candidate.name, previousName: pigeonName(pigeon), personality });
    } else {
      await addDiary(client, chat.id, 'adopted', { pigeonName: candidate.name, personality });
    }
    const ids: number[] = [];
    // In a group most members did not take part in the adoption, so it is announced.
    if (chat.kind === 'group') {
      ids.push(await insertSystemMessage(client, chat.id, { kind: 'pigeon_adopted', pigeonName: candidate.name }));
    }
    ids.push(await insertPigeonMessage(client, chat.id, pickSpeechPhrase(candidate.personality, 'content')));
    return { messageIds: ids, name: candidate.name };
  });
  await ensureDovecote().catch((err) => console.warn('[dovecote] top-up failed:', (err as Error).message));
  await emitPigeon(chat);
  await emitProgress(chat.id);
  for (const id of messageIds) await emitMessageNew(chat, id);
  await pushPigeonMessage(chat, messageIds[messageIds.length - 1], name, [meId]);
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

/**
 * While the pigeon is out with a postcard the new app is refused. Version 1 cannot show that it is away,
 * so its snack is waiting in the nest: it counts, but nothing coos.
 */
export async function feedPigeon(chatId: number, meId: number, v2 = true): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const nowMs = Date.now();
  const { insertedId, activity } = await tx(async (client) => {
    const pigeon = await lockActivePigeon(client, chat.id);
    if (!pigeon) throw conflict('pigeon.conflict_no_active_feed');
    if (v2 && (await awayUntil(client, chat.id))) throw conflict('pigeon.away');
    const hunger = currentHunger(pigeon.hunger, pigeon.hunger_updated_at, nowMs);
    const previousSpokeMs = pigeon.last_spoke_at ? new Date(pigeon.last_spoke_at).getTime() : null;
    await client.query(
      'UPDATE pigeons SET hunger = $1, hunger_updated_at = NOW(), last_spoke_at = NOW() WHERE id = $2',
      [hungerAfterFeed(hunger), pigeon.id],
    );
    const tooSoon = previousSpokeMs !== null && nowMs - previousSpokeMs < FEED_MSG_MIN_GAP_S * 1000;
    const speaks = !tooSoon && (await belowCooCaps(client, chat.id, nowMs));
    return {
      insertedId: speaks
        ? await insertPigeonMessage(client, chat.id, pickFedPhrase(pigeon.personality ?? 'chaotic'))
        : null,
      activity: await recordActivity(client, pigeon, {
        source: 'feed',
        amount: hunger >= FEED_XP_MIN_HUNGER ? XP_REWARDS.feed : 0,
        errands: ['feed'],
      }, nowMs),
    };
  });
  await emitPigeon(chat);
  if (insertedId !== null) {
    await emitMessageNew(chat, insertedId);
    await pushPigeonMessage(chat, insertedId, await pigeonSenderLabel(chat), [meId]);
  }
  await publishActivity(activity);
}

async function requireActive(client: pg.PoolClient, chatId: number): Promise<NestPigeonRow> {
  const pigeon = await lockActivePigeon(client, chatId);
  if (!pigeon) throw conflict('pigeon.conflict_no_active');
  return pigeon;
}

export async function petPigeon(chatId: number, meId: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const activity = await tx(async (client) => {
    const pigeon = await requireActive(client, chat.id);
    if (await awayUntil(client, chat.id)) throw conflict('pigeon.away');
    const pettedMs = pigeon.last_petted_at ? new Date(pigeon.last_petted_at).getTime() : 0;
    if (Date.now() - pettedMs < PET_COOLDOWN_S * 1000) throw conflict('pigeon.pet_too_soon');
    await client.query('UPDATE pigeons SET last_petted_at = NOW() WHERE id = $1', [pigeon.id]);
    return recordActivity(client, pigeon, { source: 'pet', amount: XP_REWARDS.pet, errands: ['pet'] });
  });
  await emitToChat(chat.id, { type: 'pigeon:petted', chatId: chat.id, userId: meId });
  // canPet changed even when the daily XP is used up.
  await publishActivity({ ...activity, changed: true });
}

export async function setScenery(chatId: number, meId: number, scenery: string): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  const needed = sceneryLevel(scenery);
  if (needed === null) throw badRequest('pigeon.scenery_invalid');
  await tx(async (client) => {
    const pigeon = await requireActive(client, chat.id);
    if (levelForXp(pigeon.xp) < needed) throw forbidden('pigeon.locked');
    await client.query('UPDATE pigeons SET scenery = $2 WHERE id = $1', [pigeon.id, scenery]);
  });
  await emitProgress(chat.id);
}

export async function renamePigeon(chatId: number, meId: number, input: string): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  // Control and invisible characters could hide or reverse text around the name.
  const name = input.replace(/\s/g, ' ').replace(/\p{C}/gu, '').replace(/ +/g, ' ').trim();
  if (name === '' || [...name].length > PIGEON_NAME_MAX) throw badRequest('pigeon.name_invalid');
  await tx(async (client) => {
    const pigeon = await requireActive(client, chat.id);
    const previousName = pigeonName(pigeon);
    if (previousName === name) return;
    await client.query('UPDATE pigeons SET name = $2 WHERE id = $1', [pigeon.id, name]);
    await syncRegistryName(client, pigeon, name);
    // One diary line per day is enough for an undecided nest.
    const recent = await client.query(
      "SELECT 1 FROM pigeon_diary WHERE chat_id = $1 AND kind = 'renamed' AND created_at > NOW() - INTERVAL '1 day'",
      [chat.id],
    );
    if (!recent.rowCount) await addDiary(client, chat.id, 'renamed', { pigeonName: name, previousName });
  });
  await emitPigeon(chat);
}

// Any stable number: keeps one person's submissions in a queue.
const GAME_LOCK = 724_002;

export async function submitScore(chatId: number, meId: number, game: GameId, score: number): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  if (!Number.isInteger(score) || score < 0 || score > GAME_MAX_SCORE[game]) throw badRequest('game.score_invalid');
  const activity = await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [GAME_LOCK, meId]);
    const pigeon = await requireActive(client, chat.id);
    // Across all chats: nobody plays two games at once.
    const recent = await client.query(
      'SELECT 1 FROM game_scores WHERE user_id = $1 AND game = $2 AND created_at > NOW() - make_interval(secs => $3)',
      [meId, game, GAME_MIN_GAP_S[game]],
    );
    if (recent.rowCount) throw tooMany('game.too_fast');
    const { rows: [record] } = await client.query<{ best: number | null; n: number }>(
      'SELECT MAX(score) AS best, COUNT(*)::int AS n FROM game_scores WHERE chat_id = $1 AND game = $2',
      [chat.id, game],
    );
    await client.query('INSERT INTO game_scores (chat_id, user_id, game, score) VALUES ($1, $2, $3, $4)', [chat.id, meId, game, score]);
    // The first few games would all be "records": wait until there is something to beat.
    if (record.n >= 3 && score > (record.best ?? 0)) {
      await addDiary(client, chat.id, 'game_record', { game, score, userId: meId });
    }
    return recordActivity(client, pigeon, { source: 'game', amount: gameXp(score, GAME_MAX_SCORE[game]), errands: ['play_game'] });
  });
  await publishActivity({ ...activity, changed: true });
}

export async function stylePigeon(chatId: number, meId: number, input: Record<string, unknown>): Promise<void> {
  const chat = await requirePigeonChat(chatId, meId);
  await tx(async (client) => {
    const pigeon = await lockActivePigeon(client, chat.id);
    if (!pigeon) throw conflict('pigeon.conflict_no_active_style');
    const before = pigeonStyleFromRow(pigeon as unknown as Record<string, unknown>);
    const kept = [...new Set([...pigeon.kept, ...lookKeys(before)])];
    const style = normalisePigeonStyle(input);
    const locks = lockedLook(style, levelForXp(pigeon.xp), kept);
    if (locks.length > 0) throw forbidden(locks.includes('christmas') ? 'pigeon.christmas' : 'pigeon.locked');
    if (!isChristmas()) {
      // The app cannot see the Christmas things in the box: changing something else must not throw them away.
      const boxed = before.accessories.filter((id) => isChristmasThing('accessories', id));
      style.accessories = normalisePigeonStyle({ accessories: [...style.accessories, ...boxed] }).accessories;
      if (style.food === EVERYDAY_FOOD && isChristmasThing('foods', before.food)) style.food = before.food;
    }
    const accessories = style.accessories.length > 0 ? style.accessories.join(',') : null;
    await client.query(
      'UPDATE pigeons SET color = $1, eyes = $2, food = $3, accessories = $4, kept = $6 WHERE id = $5',
      [style.color, style.eyes, style.food, accessories, pigeon.id, kept],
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
  // Blocked chats stay quiet: no coos, no pushes, nothing piling up for later.
  const pigeons = await query<PigeonRow>(
    `SELECT p.* FROM pigeons p JOIN chats c ON c.id = p.chat_id
      WHERE p.status = 'active' AND c.status = 'accepted'
        AND EXISTS (SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.left_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE c.kind = 'direct'
              AND ((b.blocker_id = c.user_a_id AND b.blocked_id = c.user_b_id)
                OR (b.blocker_id = c.user_b_id AND b.blocked_id = c.user_a_id)))`,
  );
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
      if (!(await belowCooCaps(pool, pigeon.chat_id, nowMs))) continue;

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

      const chat = await getChatRow(pigeon.chat_id);
      if (!chat) continue;
      const messageId = await insertPigeonMessage(pool, chat.id, pickSpeechPhrase(pigeon.personality ?? 'chaotic', band));
      await emitMessageNew(chat, messageId);
      // At night it may still mumble in the chat, but it does not make phones buzz.
      const hour = romeHour(nowMs);
      if (hour >= 7 && hour < 23) {
        pushPigeonMessage(chat, messageId, pigeonName(pigeon), [])
          .catch((err: Error) => console.warn('[pigeon] push failed for chat', chat.id, err.message));
      }
    } catch (err) {
      console.warn('[pigeon] speak tick failed for chat', pigeon.chat_id, (err as Error).message);
    }
  }
}

/** Flags messages whose disappearing timer elapsed and tells both clients to drop them. */
export async function runExpiryTick(): Promise<void> {
  const rows = await query<{ id: number; chat_id: number; media_id: number | null }>(
    `WITH due AS (
       SELECT id, media_id FROM messages
        WHERE expired_at IS NULL AND expires_at IS NOT NULL AND expires_at <= NOW() FOR UPDATE SKIP LOCKED
     ), gone_polls AS (DELETE FROM polls WHERE message_id IN (SELECT id FROM due)),
        gone_postcards AS (DELETE FROM postcards WHERE message_id IN (SELECT id FROM due))
     UPDATE messages m
        SET expired_at = NOW(), content = '', sticker = NULL, media_id = NULL, link_preview = NULL, mentions = '{}'
       FROM due WHERE m.id = due.id
      RETURNING m.id, m.chat_id, due.media_id`,
  );
  // Disappearing means the photo too, not just the words under it.
  await releaseMedia(rows.map((row) => row.media_id));
  for (const row of rows) {
    const chats = await query<ChatRow>('SELECT * FROM chats WHERE id = $1', [row.chat_id]);
    if (!chats[0]) continue;
    await emitMessageRemoved(chats[0], row.id);
    const unpinned = await query<{ chat_id: number }>(
      'DELETE FROM chat_pins WHERE message_id = $1 RETURNING chat_id',
      [row.id],
    );
    if (unpinned.length > 0) await emitPinned(chats[0]);
  }
}

/** Hourly housekeeping: old pigeon coos and expired rows. Never removes a message somebody wrote. */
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
  await exec("DELETE FROM messages WHERE author_kind = 'pigeon' AND created_at < $1", [cutoff]);
  await exec('DELETE FROM messages WHERE expired_at IS NOT NULL AND expired_at < $1', [cutoff]);
  await exec('DELETE FROM refresh_tokens WHERE expires_at < NOW()');
  await exec("DELETE FROM revoked_sessions WHERE revoked_at < NOW() - INTERVAL '180 days'");

  // Data minimisation: drop one-time codes once used or expired, and stale push tokens.
  await exec("DELETE FROM recovery_codes WHERE created_at < NOW() - INTERVAL '365 days'");
  await exec("DELETE FROM email_codes WHERE created_at < NOW() - INTERVAL '1 day'");
  await exec("DELETE FROM push_tokens WHERE updated_at < NOW() - INTERVAL '365 days'");
  await exec("DELETE FROM contact_requests WHERE created_at < NOW() - INTERVAL '365 days'");

  await exec("DELETE FROM pigeon_xp_days WHERE day < CURRENT_DATE - 60");

  // Uploads that nothing points at any more: remove the rows, then the files.
  const orphans = await query<{ storage_key: string; thumb_key: string | null }>(
    `DELETE FROM media md
      WHERE md.created_at < NOW() - INTERVAL '1 day'
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.media_id = md.id)
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.avatar_media_id = md.id)
        AND NOT EXISTS (SELECT 1 FROM chats c WHERE c.avatar_media_id = md.id)
      RETURNING md.storage_key, md.thumb_key`,
  );
  if (orphans.length > 0) {
    await deleteMediaFiles(orphans.flatMap((m) => (m.thumb_key ? [m.storage_key, m.thumb_key] : [m.storage_key])));
  }

  await runSecretMaintenance();
  await runDiaryTick(nowMs);
}
