import type pg from 'pg';
import {
  addDays,
  DIARY_MOMENTS,
  ERRAND_TARGETS,
  errandPossible,
  FEED_MSG_MIN_GAP_S,
  hashSeed,
  levelForXp,
  PET_COOLDOWN_S,
  pickContextPhrase,
  pickErrand,
  PIGEON_MSGS_PER_DAY,
  PIGEON_MSGS_PER_HOUR,
  romeDay,
  romeHour,
  seasonalScenery,
  lookKeys,
  pigeonStyleFromRow,
  unlocksAtLevel,
  weekStart,
  XP_DAILY_CAPS,
  XP_REWARDS,
  xpForLevel,
  type DiaryData,
  type DiaryEntry,
  type DiaryKind,
  type Errand,
  type ErrandKind,
  type GameId,
  type PigeonPersonality,
  type PigeonProgress,
  type Souvenir,
  type SpeechContext,
  type SystemEvent,
  type XpSource,
} from '@pigeon/shared';
import { toUserV2, type UserRow } from './auth';
import { getChatRow, isBlockedBetween, memberIds, type ChatRow, type PigeonRow } from './chat-service';
import { one, pool, query, toIsoRequired, tx } from './db';
import { emitMessageNew } from './events';
import { isOnline, sendToUser } from './realtime';

export type NestPigeonRow = PigeonRow & { xp: number; scenery: string; last_petted_at: Date | null };

type Db = pg.PoolClient | typeof pool;

/** SQL for "midnight in Italy" of a YYYY-MM-DD parameter. */
const romeMidnight = (param: string) => `((${param}::date)::timestamp AT TIME ZONE 'Europe/Rome')`;

// --- Building blocks ----------------------------------------------------------

/** Locks the chat's active pigeon. Every progress change goes through this lock, so caps cannot be raced. */
export async function lockActivePigeon(client: pg.PoolClient, chatId: number): Promise<NestPigeonRow | null> {
  const { rows } = await client.query<NestPigeonRow>(
    "SELECT * FROM pigeons WHERE chat_id = $1 AND status = 'active' FOR UPDATE",
    [chatId],
  );
  return rows[0] ?? null;
}

const EXPIRES_SQL = `(SELECT CASE WHEN c.disappearing_seconds > 0
    THEN NOW() + make_interval(secs => c.disappearing_seconds) END FROM chats c WHERE c.id = $1)`;

export async function insertPigeonMessage(client: Db, chatId: number, content: string): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, content, expires_at)
     VALUES ($1, NULL, 'pigeon', $2, ${EXPIRES_SQL}) RETURNING id`,
    [chatId, content],
  );
  return rows[0].id;
}

/** The text is left empty: clients (and client-version.ts for v1 apps) render the event itself. */
export async function insertSystemMessage(client: Db, chatId: number, event: SystemEvent): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO messages (chat_id, user_id, author_kind, content, system_event, expires_at)
     VALUES ($1, NULL, 'system', '', $2, ${EXPIRES_SQL}) RETURNING id`,
    [chatId, JSON.stringify(event)],
  );
  return rows[0].id;
}

export async function addDiary<K extends DiaryKind>(client: Db, chatId: number, kind: K, data: DiaryData[K]): Promise<void> {
  await client.query('INSERT INTO pigeon_diary (chat_id, kind, data) VALUES ($1, $2, $3)', [chatId, kind, JSON.stringify(data)]);
}

export function pigeonName(pigeon: { name: string | null }): string {
  return pigeon.name ?? 'Piccione';
}

export async function chatBlocked(chat: ChatRow): Promise<boolean> {
  return chat.kind === 'direct' && isBlockedBetween(chat.user_a_id, chat.user_b_id);
}

/** When the pigeon lands, if it is out with a postcard. A deleted card does not count: it turns back at once. */
export async function awayUntil(client: Db, chatId: number): Promise<Date | null> {
  const { rows } = await client.query<{ until: Date | null }>(
    `SELECT MAX(pc.arrives_at) AS until FROM postcards pc JOIN messages m ON m.id = pc.message_id
      WHERE m.chat_id = $1 AND pc.landed_at IS NULL AND m.deleted_at IS NULL AND m.expired_at IS NULL`,
    [chatId],
  );
  return rows[0].until;
}

/** The pigeon may only speak a few times per hour and per day, whatever the reason, and never while it is out. */
export async function belowCooCaps(client: Db, chatId: number, nowMs: number): Promise<boolean> {
  const { rows } = await client.query<{ hour: number; day: number }>(
    `SELECT COUNT(*) FILTER (WHERE created_at >= $2)::int AS hour, COUNT(*)::int AS day
       FROM messages WHERE chat_id = $1 AND author_kind = 'pigeon' AND created_at >= $3`,
    [chatId, new Date(nowMs - 3600_000), new Date(nowMs - 86400_000)],
  );
  return rows[0].hour < PIGEON_MSGS_PER_HOUR && rows[0].day < PIGEON_MSGS_PER_DAY && !(await awayUntil(client, chatId));
}

// --- Daily errand ---------------------------------------------------------------

/** Today's errand, created on first use and swapped if the chat can no longer do it. */
async function ensureErrand(client: pg.PoolClient, chatId: number, day: string): Promise<Errand> {
  const { rows } = await client.query<{ kind: ErrandKind; target: number; progress: number; completed_at: Date | null }>(
    'SELECT kind, target, progress, completed_at FROM pigeon_errands WHERE chat_id = $1 AND day = $2 FOR UPDATE',
    [chatId, day],
  );
  const row = rows[0];
  const stored = row
    ? { kind: row.kind, target: row.target, progress: row.progress, completed: row.completed_at !== null }
    : null;
  const conditional = stored?.kind === 'both_write' || stored?.kind === 'send_postcard';
  if (stored && (!conditional || stored.completed || stored.progress > 0)) return stored;

  const { rows: [able] } = await client.query<{ members: number }>(
    'SELECT COUNT(*)::int AS members FROM chat_members WHERE chat_id = $1 AND left_at IS NULL',
    [chatId],
  );
  const ability = { members: able.members, canSendPostcard: !(await awayUntil(client, chatId)) };
  if (stored && errandPossible(stored.kind, ability)) return stored;
  const kind = pickErrand(chatId, day, ability);
  const target = ERRAND_TARGETS[kind];
  await client.query(
    `INSERT INTO pigeon_errands (chat_id, day, kind, target) VALUES ($1, $2, $3, $4)
     ON CONFLICT (chat_id, day) DO UPDATE SET kind = $3, target = $4, progress = 0`,
    [chatId, day, kind, target],
  );
  return { kind, target, progress: 0, completed: false };
}

async function advanceErrand(client: pg.PoolClient, pigeon: NestPigeonRow, kinds: ErrandKind[], day: string): Promise<{ moved: boolean; completed: boolean }> {
  const errand = await ensureErrand(client, pigeon.chat_id, day);
  if (errand.completed || !kinds.includes(errand.kind)) return { moved: false, completed: false };
  let progress = errand.progress + 1;
  if (errand.kind === 'both_write') {
    // Counts people, not messages: one person writing ten times is still one.
    const { rows } = await client.query<{ n: number }>(
      `SELECT COUNT(DISTINCT user_id)::int AS n FROM messages
        WHERE chat_id = $1 AND author_kind = 'user' AND created_at >= ${romeMidnight('$2')}`,
      [pigeon.chat_id, day],
    );
    progress = rows[0].n;
  }
  progress = Math.min(errand.target, progress);
  if (progress <= errand.progress) return { moved: false, completed: false };
  const completed = progress >= errand.target;
  await client.query(
    'UPDATE pigeon_errands SET progress = $3, completed_at = CASE WHEN $4 THEN NOW() END WHERE chat_id = $1 AND day = $2',
    [pigeon.chat_id, day, progress, completed],
  );
  if (completed) {
    const { rows } = await client.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM pigeon_errands WHERE chat_id = $1 AND completed_at IS NOT NULL',
      [pigeon.chat_id],
    );
    if (rows[0].n === 1 || rows[0].n === 10 || rows[0].n % 50 === 0) {
      await addDiary(client, pigeon.chat_id, 'errands', { pigeonName: pigeonName(pigeon), count: rows[0].n });
    }
  }
  return { moved: true, completed };
}

// --- XP ---------------------------------------------------------------------------

export type ActivityResult = { chatId: number; gained: number; changed: boolean; leveledUp: boolean; level: number; messageIds: number[] };

async function grant(client: pg.PoolClient, chatId: number, source: XpSource, amount: number, day: string): Promise<number> {
  const wanted = Math.max(0, Math.trunc(amount));
  if (wanted === 0) return 0;
  const { rows } = await client.query<{ amount: number }>(
    'SELECT amount FROM pigeon_xp_days WHERE chat_id = $1 AND day = $2 AND source = $3',
    [chatId, day, source],
  );
  const gained = Math.min(wanted, XP_DAILY_CAPS[source] - (rows[0]?.amount ?? 0));
  if (gained <= 0) return 0;
  await client.query(
    `INSERT INTO pigeon_xp_days (chat_id, day, source, amount) VALUES ($1, $2, $3, $4)
     ON CONFLICT (chat_id, day, source) DO UPDATE SET amount = pigeon_xp_days.amount + $4`,
    [chatId, day, source, gained],
  );
  return gained;
}

/** Books one shared activity inside the caller's transaction. `pigeon` must come from lockActivePigeon. */
export async function recordActivity(
  client: pg.PoolClient,
  pigeon: NestPigeonRow,
  activity: { source?: XpSource; amount?: number; errands?: ErrandKind[] },
  nowMs = Date.now(),
): Promise<ActivityResult> {
  const chatId = pigeon.chat_id;
  const day = romeDay(nowMs);
  let gained = activity.source ? await grant(client, chatId, activity.source, activity.amount ?? 0, day) : 0;
  let moved = false;
  if (activity.errands?.length) {
    const errand = await advanceErrand(client, pigeon, activity.errands, day);
    moved = errand.moved;
    if (errand.completed) gained += await grant(client, chatId, 'errand', XP_REWARDS.errand, day);
  }
  const before = levelForXp(pigeon.xp);
  const level = levelForXp(pigeon.xp + gained);
  const messageIds: number[] = [];
  if (gained > 0) {
    await client.query('UPDATE pigeons SET xp = xp + $2 WHERE id = $1', [pigeon.id, gained]);
    pigeon.xp += gained;
  }
  if (level > before) {
    const name = pigeonName(pigeon);
    messageIds.push(await insertSystemMessage(client, chatId, { kind: 'pigeon_level', pigeonName: name, level }));
    const unlocked = { accessories: [] as string[], colors: [] as string[], foods: [] as string[], sceneries: [] as string[] };
    for (let l = before + 1; l <= level; l += 1) {
      const step = unlocksAtLevel(l);
      unlocked.accessories.push(...step.accessories);
      unlocked.colors.push(...step.colors);
      unlocked.foods.push(...step.foods);
      unlocked.sceneries.push(...step.sceneries);
    }
    await addDiary(client, chatId, 'level_up', { pigeonName: name, level, ...unlocked });
  }
  return { chatId, gained, changed: gained > 0 || moved, leveledUp: level > before, level, messageIds };
}

/** Tells the chat what recordActivity did. Call it after the commit. */
export async function publishActivity(result: ActivityResult): Promise<void> {
  if (!result.changed) return;
  const chat = await getChatRow(result.chatId);
  if (!chat) return;
  for (const id of result.messageIds) await emitMessageNew(chat, id);
  await emitProgress(result.chatId, result.leveledUp);
  if (result.leveledUp) await tryContextCoo(chat, 'level_up');
}

export async function awardXp(chatId: number, source: XpSource, amount: number, nowMs = Date.now()): Promise<ActivityResult | null> {
  const result = await tx(async (client) => {
    const pigeon = await lockActivePigeon(client, chatId);
    return pigeon ? recordActivity(client, pigeon, { source, amount }, nowMs) : null;
  });
  if (result) await publishActivity(result);
  return result;
}

// --- Progress payload ---------------------------------------------------------------

export async function buildProgress(chatId: number, nowMs = Date.now()): Promise<((viewerId: number) => PigeonProgress) | null> {
  const pigeon = await one<NestPigeonRow>("SELECT * FROM pigeons WHERE chat_id = $1 AND status = 'active'", [chatId]);
  if (!pigeon) return null;
  const day = romeDay(nowMs);
  const errand = await tx(async (client) => {
    // Same lock as every writer, so two readers cannot create two errands.
    if (!(await lockActivePigeon(client, chatId))) return null;
    return ensureErrand(client, chatId, day);
  });
  const [away, souvenirs, scores] = await Promise.all([
    awayUntil(pool, chatId),
    query<{ kind: Souvenir; count: number }>(
      'SELECT kind, COUNT(*)::int AS count FROM pigeon_souvenirs WHERE chat_id = $1 GROUP BY kind ORDER BY MIN(id)',
      [chatId],
    ),
    query<UserRow & { game: GameId; best: number }>(
      `SELECT u.*, s.game, s.best
         FROM (SELECT game, user_id, MAX(score) AS best, MIN(id) AS first FROM game_scores
                WHERE chat_id = $1 AND created_at >= ${romeMidnight('$2')} GROUP BY game, user_id) s
         JOIN chat_members cm ON cm.chat_id = $1 AND cm.user_id = s.user_id AND cm.left_at IS NULL
         JOIN users u ON u.id = s.user_id
        ORDER BY s.best DESC, s.first`,
      [chatId, weekStart(day)],
    ),
  ]);
  const level = levelForXp(pigeon.xp);
  const next = xpForLevel(level + 1);
  const board = (game: GameId, viewerId: number) =>
    scores.filter((s) => s.game === game).slice(0, 10).map((s) => ({ user: toUserV2(s, viewerId), score: s.best }));
  return (viewerId) => ({
    xp: pigeon.xp,
    level,
    levelXp: xpForLevel(level),
    nextLevelXp: next > xpForLevel(level) ? next : null,
    scenery: seasonalScenery(pigeon.scenery, level, nowMs),
    awayUntil: away ? toIsoRequired(away) : null,
    // What it wears now counts too: after taking it off, it can be put back on.
    kept: [...new Set([...pigeon.kept, ...lookKeys(pigeonStyleFromRow(pigeon as unknown as Record<string, unknown>))])],
    canPet: !pigeon.last_petted_at || nowMs - new Date(pigeon.last_petted_at).getTime() >= PET_COOLDOWN_S * 1000,
    errand,
    souvenirs,
    leaderboard: { crumbs: board('crumbs', viewerId), race: board('race', viewerId) },
  });
}

export async function emitProgress(chatId: number, leveledUp = false): Promise<void> {
  const online = (await memberIds(chatId)).filter(isOnline);
  const progress = online.length > 0 ? await buildProgress(chatId) : null;
  if (!progress) return;
  for (const uid of online) {
    sendToUser(uid, { type: 'pigeon:progress', chatId, progress: progress(uid), leveledUp });
  }
}

export async function listDiary(chatId: number, beforeId: number | null, limit = 30): Promise<{ entries: DiaryEntry[]; hasMore: boolean }> {
  const rows = await query<{ id: number; kind: string; data: Record<string, unknown>; created_at: Date }>(
    `SELECT id, kind, data, created_at FROM pigeon_diary
      WHERE chat_id = $1 AND ($2::bigint IS NULL OR id < $2) ORDER BY id DESC LIMIT $3`,
    [chatId, beforeId, limit + 1],
  );
  return {
    entries: rows.slice(0, limit).map((r) => ({ id: r.id, kind: r.kind, data: r.data, createdAt: toIsoRequired(r.created_at) })),
    hasMore: rows.length > limit,
  };
}

// --- Reactions to what happens in the chat ---------------------------------------------

/** One unprompted line about the moment, within the usual caps. No push: people are already here. */
async function tryContextCoo(chat: ChatRow, context: SpeechContext, nowMs = Date.now()): Promise<void> {
  const id = await tx(async (client) => {
    const pigeon = await lockActivePigeon(client, chat.id);
    if (!pigeon) return null;
    const spokeMs = pigeon.last_spoke_at ? new Date(pigeon.last_spoke_at).getTime() : 0;
    if (nowMs - spokeMs < FEED_MSG_MIN_GAP_S * 1000 || !(await belowCooCaps(client, chat.id, nowMs))) return null;
    await client.query('UPDATE pigeons SET last_spoke_at = NOW() WHERE id = $1', [pigeon.id]);
    return insertPigeonMessage(client, chat.id, pickContextPhrase(pigeon.personality ?? 'chaotic', context));
  });
  if (id !== null) await emitMessageNew(chat, id);
}

const LONG_SILENCE_MS = 3 * 86400_000;

/** Which moment (if any) deserves a comment. Looks at the clock only, never at the message. */
export function contextFor(previousMs: number, nowMs: number, roll: number): SpeechContext | null {
  if (nowMs - previousMs >= LONG_SILENCE_MS) return 'long_silence';
  if (romeHour(nowMs) < 5) return roll < 0.1 ? 'late_night' : null;
  if (romeDay(previousMs) !== romeDay(nowMs)) return roll < 0.35 ? 'first_today' : null;
  return null;
}

export type UserMessageKind = 'text' | 'image' | 'video' | 'file' | 'voice' | 'sticker' | 'poll' | 'postcard';

/** Called after every human message. Never throws: the message is already sent. */
export async function onUserMessage(chatId: number, userId: number, kind: UserMessageKind): Promise<void> {
  try {
    const nowMs = Date.now();
    const day = romeDay(nowMs);
    const state = await one<{ chat_xp: number; errand_kind: ErrandKind | null; errand_done: boolean }>(
      `SELECT COALESCE(x.amount, 0) AS chat_xp, e.kind AS errand_kind, e.completed_at IS NOT NULL AS errand_done
         FROM pigeons p
         LEFT JOIN pigeon_xp_days x ON x.chat_id = p.chat_id AND x.day = $2 AND x.source = 'chat'
         LEFT JOIN pigeon_errands e ON e.chat_id = p.chat_id AND e.day = $2
        WHERE p.chat_id = $1 AND p.status = 'active'`,
      [chatId, day],
    );
    if (!state) return;
    const recent = await query<{ user_id: number | null; created_at: Date }>(
      "SELECT user_id, created_at FROM messages WHERE chat_id = $1 AND author_kind = 'user' ORDER BY id DESC LIMIT 2",
      [chatId],
    );
    const previous = recent[1] ?? null;
    const previousMs = previous ? new Date(previous.created_at).getTime() : null;

    const errands: ErrandKind[] = ['both_write'];
    if (kind === 'image') errands.push('send_photo');
    if (kind === 'voice') errands.push('send_voice');
    // 'send_postcard' is booked by insertPostcard: by now the pigeon is out and the errand would look impossible.
    const errandOpen = state.errand_kind === null || (!state.errand_done && errands.includes(state.errand_kind));

    // Only answering somebody earns XP, so writing alone is worth nothing.
    const isReply = previous !== null && previousMs !== null && recent[0].user_id === userId
      && previous.user_id !== userId && nowMs - previousMs < 86400_000;
    const earns = isReply && state.chat_xp < XP_DAILY_CAPS.chat;
    if (earns || errandOpen) {
      const result = await tx(async (client) => {
        const pigeon = await lockActivePigeon(client, chatId);
        return pigeon
          ? recordActivity(client, pigeon, { source: 'chat', amount: earns ? XP_REWARDS.chat : 0, errands }, nowMs)
          : null;
      });
      if (result) await publishActivity(result);
    }

    const context = previousMs === null ? null : contextFor(previousMs, nowMs, Math.random());
    if (context) {
      const chat = await getChatRow(chatId);
      if (chat) await tryContextCoo(chat, context, nowMs);
    }
  } catch (err) {
    console.warn('[pigeon] onUserMessage failed for chat', chatId, (err as Error).message);
  }
}

// --- Diary tick --------------------------------------------------------------------------

const DAY_MILESTONES = [7, 30, 100, 200, 365, 500, 730, 1000, 1095, 1461];

/** Weekly recap, anniversaries and small adventures. Safe to run as often as you like. */
export async function runDiaryTick(nowMs = Date.now()): Promise<void> {
  const day = romeDay(nowMs);
  const monday = weekStart(day);
  // The recap comes out on Monday at 9; Tuesday is the safety net for a server that was off.
  const recapTime = (day === monday && romeHour(nowMs) >= 9) || day === addDays(monday, 1);
  const pigeons = await query<{ chat_id: number }>("SELECT chat_id FROM pigeons WHERE status = 'active'");
  for (const { chat_id: chatId } of pigeons) {
    try {
      await tx(async (client) => {
        const pigeon = await lockActivePigeon(client, chatId);
        if (!pigeon) return;
        if (recapTime) await writeRecap(client, pigeon, addDays(monday, -7), monday);
        await writeAnniversary(client, pigeon, nowMs);
        if (romeHour(nowMs) >= 12 && hashSeed(`moment:${chatId}:${day}`) % 6 === 0) await writeMoment(client, pigeon, day);
      });
    } catch (err) {
      console.warn('[pigeon] diary tick failed for chat', chatId, (err as Error).message);
    }
  }
}

async function writeRecap(client: pg.PoolClient, pigeon: NestPigeonRow, from: string, to: string): Promise<void> {
  const chatId = pigeon.chat_id;
  const done = await client.query(
    "SELECT 1 FROM pigeon_diary WHERE chat_id = $1 AND kind = 'weekly_recap' AND data->>'weekStart' = $2",
    [chatId, from],
  );
  if (done.rowCount) return;
  const between = (column: string) => `${column} >= ${romeMidnight('$2')} AND ${column} < ${romeMidnight('$3')}`;
  const { rows: [n] } = await client.query<Record<'messages' | 'xp' | 'errands' | 'games' | 'postcards' | 'souvenirs', number>>(
    `SELECT
      (SELECT COUNT(*) FROM messages WHERE chat_id = $1 AND author_kind = 'user' AND ${between('created_at')})::int AS messages,
      (SELECT COALESCE(SUM(amount), 0) FROM pigeon_xp_days WHERE chat_id = $1 AND day >= $2::date AND day < $3::date)::int AS xp,
      (SELECT COUNT(*) FROM pigeon_errands WHERE chat_id = $1 AND completed_at IS NOT NULL AND day >= $2::date AND day < $3::date)::int AS errands,
      (SELECT COUNT(*) FROM game_scores WHERE chat_id = $1 AND ${between('created_at')})::int AS games,
      (SELECT COUNT(*) FROM pigeon_diary WHERE chat_id = $1 AND kind = 'postcard' AND ${between('created_at')})::int AS postcards,
      (SELECT COUNT(*) FROM pigeon_souvenirs WHERE chat_id = $1 AND ${between('found_at')})::int AS souvenirs`,
    [chatId, from, to],
  );
  // A quiet week is simply not mentioned.
  if (n.messages === 0 && n.xp === 0) return;
  await addDiary(client, chatId, 'weekly_recap', {
    weekStart: from,
    pigeonName: pigeonName(pigeon),
    personality: (pigeon.personality ?? 'chaotic') as PigeonPersonality,
    variant: hashSeed(`recap:${chatId}:${from}`) % 100,
    ...n,
  });
}

async function writeAnniversary(client: pg.PoolClient, pigeon: NestPigeonRow, nowMs: number): Promise<void> {
  const { rows } = await client.query<{ adopted_at: Date | null }>(
    'SELECT adopted_at FROM pigeon_registry WHERE id = $1',
    [pigeon.registry_id],
  );
  const since = rows[0]?.adopted_at ?? pigeon.created_at;
  const days = Math.floor((nowMs - new Date(since).getTime()) / 86400_000);
  // Two days of slack for downtime; older milestones are not backfilled.
  const milestone = DAY_MILESTONES.find((m) => days >= m && days <= m + 2);
  if (!milestone) return;
  const done = await client.query(
    "SELECT 1 FROM pigeon_diary WHERE chat_id = $1 AND kind = 'days' AND data->>'days' = $2 AND created_at >= $3",
    [pigeon.chat_id, String(milestone), since],
  );
  if (!done.rowCount) await addDiary(client, pigeon.chat_id, 'days', { pigeonName: pigeonName(pigeon), days: milestone });
}

async function writeMoment(client: pg.PoolClient, pigeon: NestPigeonRow, day: string): Promise<void> {
  const { rows: [state] } = await client.query<{ today: boolean; active: boolean; total: number }>(
    `SELECT EXISTS (SELECT 1 FROM pigeon_diary WHERE chat_id = $1 AND kind = 'moment' AND created_at >= ${romeMidnight('$2')}) AS today,
            EXISTS (SELECT 1 FROM messages WHERE chat_id = $1 AND author_kind = 'user' AND created_at > NOW() - INTERVAL '7 days') AS active,
            (SELECT COUNT(*) FROM pigeon_diary WHERE chat_id = $1 AND kind = 'moment')::int AS total`,
    [pigeon.chat_id, day],
  );
  if (state.today || !state.active) return;
  await addDiary(client, pigeon.chat_id, 'moment', {
    pigeonName: pigeonName(pigeon),
    personality: (pigeon.personality ?? 'chaotic') as PigeonPersonality,
    // Walks through all the moments before repeating one.
    moment: DIARY_MOMENTS[(hashSeed(`moments:${pigeon.chat_id}`) + state.total) % DIARY_MOMENTS.length],
  });
}
