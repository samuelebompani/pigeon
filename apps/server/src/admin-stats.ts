import {
  currentHunger,
  hungerBand,
  MESSAGE_STICKERS,
  PIGEON_COLORS,
  PIGEON_EYE_COLORS,
  PIGEON_FOODS,
  PIGEON_LIFE_STAGES,
  PIGEON_PERSONALITIES,
  REPORT_REASONS,
  type AdminStats,
} from '@pigeon/shared';
import { one, query } from './db';
import { freeDiskBytes } from './media';

/** Pigeon 2 counters, next to the v1 shape the dashboard already knows. */
export type AdminExtras = {
  groups: { total: number; members: number };
  media: { files: number; bytes: number; freeBytes: number };
  polls: number;
  postcards: number;
  secretChats: number;
  webPush: number;
};

/**
 * Aggregated, anonymised statistics for the admin dashboard.
 * Only counts are returned: never usernames, message contents or IP addresses.
 */

function pct(part: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, Math.round((part / total) * 100))) : 0;
}

function num(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Last 14 UTC days (oldest first) as YYYY-MM-DD strings. */
function lastDays(count: number, nowMs: number): string[] {
  const now = new Date(nowMs);
  const days: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    days.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10));
  }
  return days;
}

export async function buildAdminStats(nowMs = Date.now()): Promise<AdminStats & AdminExtras> {
  const [users, activeUsers, chats, activeChats, messages, pigeons, registry] = await Promise.all([
    one<{ total: number; new_24h: number; new_7d: number; new_30d: number; receipts_off: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS new_24h,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS new_7d,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS new_30d,
              COUNT(*) FILTER (WHERE read_receipts = FALSE)::int AS receipts_off
         FROM users`,
    ),
    one<{ d7: number; d30: number }>(
      `SELECT COUNT(DISTINCT user_id) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS d7,
              COUNT(DISTINCT user_id) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS d30
         FROM messages
        WHERE user_id IS NOT NULL`,
    ),
    one<{ total: number; accepted: number; pending: number; declined: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'accepted')::int AS accepted,
              COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE status = 'declined')::int AS declined
         FROM chats WHERE kind <> 'secret'`,
    ),
    one<{ d7: number; d30: number }>(
      `SELECT COUNT(DISTINCT chat_id) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS d7,
              COUNT(DISTINCT chat_id) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS d30
         FROM messages`,
    ),
    one<{
      total: number; human: number; pigeon: number; stickers: number; replies: number; edited: number;
      ephemeral: number; last_24h: number; last_7d: number; last_30d: number; removed: number; avg_length: number;
    }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE author_kind = 'user')::int AS human,
              COUNT(*) FILTER (WHERE author_kind = 'pigeon')::int AS pigeon,
              COUNT(*) FILTER (WHERE sticker IS NOT NULL)::int AS stickers,
              COUNT(*) FILTER (WHERE reply_to_id IS NOT NULL)::int AS replies,
              COUNT(*) FILTER (WHERE edited_at IS NOT NULL)::int AS edited,
              COUNT(*) FILTER (WHERE expires_at IS NOT NULL)::int AS ephemeral,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS last_24h,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7d,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS last_30d,
              COUNT(*) FILTER (WHERE deleted_at IS NOT NULL OR expired_at IS NOT NULL)::int AS removed,
              COALESCE(ROUND(AVG(CHAR_LENGTH(content))
                FILTER (WHERE author_kind = 'user' AND deleted_at IS NULL AND expired_at IS NULL)), 0)::int AS avg_length
         FROM messages WHERE author_kind <> 'system'`,
    ),
    one<{
      active: number; pending: number; avg_age_days: number; spoke_24h: number; spoke_7d: number;
      never_spoke: number; without_pigeon: number; dovecote_now: number; reserved_now: number;
    }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active,
              (SELECT COUNT(*)::int FROM pigeon_requests) AS pending,
              (SELECT COUNT(*)::int FROM dovecote WHERE reserved_chat_id IS NULL) AS dovecote_now,
              (SELECT COUNT(*)::int FROM dovecote WHERE reserved_chat_id IS NOT NULL) AS reserved_now,
              COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (NOW() - created_at)) / 86400)
                FILTER (WHERE status = 'active')), 0)::int AS avg_age_days,
              COUNT(*) FILTER (WHERE status = 'active' AND last_spoke_at >= NOW() - INTERVAL '24 hours')::int AS spoke_24h,
              COUNT(*) FILTER (WHERE status = 'active' AND last_spoke_at >= NOW() - INTERVAL '7 days')::int AS spoke_7d,
              COUNT(*) FILTER (WHERE status = 'active' AND last_spoke_at IS NULL)::int AS never_spoke,
              (SELECT COUNT(*)::int FROM chats c
                 LEFT JOIN pigeons p ON p.chat_id = c.id
                WHERE c.status = 'accepted' AND c.kind <> 'secret' AND p.id IS NULL) AS without_pigeon
         FROM pigeons`,
    ),
    one<{
      total: number; adopted: number; dovecote: number; reserved: number; returned: number;
      adoptions: number; with_accessories: number; new_7d: number; new_30d: number;
    }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'adopted')::int AS adopted,
              COUNT(*) FILTER (WHERE status = 'dovecote')::int AS dovecote,
              COUNT(*) FILTER (WHERE status = 'reserved')::int AS reserved,
              COUNT(*) FILTER (WHERE status = 'dovecote' AND origin = 'returned')::int AS returned,
              COALESCE(SUM(adoptions), 0)::int AS adoptions,
              COUNT(*) FILTER (WHERE accessories IS NOT NULL AND accessories <> '')::int AS with_accessories,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS new_7d,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS new_30d
         FROM pigeon_registry`,
    ),
  ]);

  const [
    interactionRow,
    pigeonNames,
    personalityRows,
    stageRows,
    stickerRows,
    reasonRows,
    hungerRows,
    colorRows,
    eyeRows,
    foodRows,
    accessoryRows,
    messageTrendRows,
    userTrendRows,
    pigeonTrendRows,
  ] = await Promise.all([
    one<{
      reactions: number; pins: number; bookmarks: number; blocks: number; reports_total: number;
      reports_open: number; reports_reviewed: number; reports_dismissed: number;
    }>(
      `SELECT (SELECT COUNT(*)::int FROM message_reactions) AS reactions,
              (SELECT COUNT(*)::int FROM chat_pins) AS pins,
              (SELECT COUNT(*)::int FROM message_bookmarks) AS bookmarks,
              (SELECT COUNT(*)::int FROM blocks) AS blocks,
              (SELECT COUNT(*)::int FROM reports) AS reports_total,
              (SELECT COUNT(*)::int FROM reports WHERE status = 'open') AS reports_open,
              (SELECT COUNT(*)::int FROM reports WHERE status = 'reviewed') AS reports_reviewed,
              (SELECT COUNT(*)::int FROM reports WHERE status = 'dismissed') AS reports_dismissed`,
    ),
    query<{ name: string }>(
      `SELECT DISTINCT name FROM pigeon_registry
        WHERE name IS NOT NULL AND name <> ''
        ORDER BY name ASC`,
    ),
    query<{ personality: string; count: number }>(
      `SELECT personality, COUNT(*)::int AS count FROM pigeon_registry
        WHERE personality IS NOT NULL
        GROUP BY personality`,
    ),
    query<{ key: string; count: number }>(
      `SELECT stage AS key, COUNT(*)::int AS count FROM pigeon_registry GROUP BY stage`,
    ),
    query<{ sticker: string; count: number }>(
      'SELECT sticker, COUNT(*)::int AS count FROM messages WHERE sticker IS NOT NULL GROUP BY sticker',
    ),
    query<{ reason: string; count: number }>(
      'SELECT reason, COUNT(*)::int AS count FROM reports GROUP BY reason',
    ),
    query<{ hunger: number; hunger_updated_at: Date }>(
      "SELECT hunger, hunger_updated_at FROM pigeons WHERE status = 'active'",
    ),
    query<{ key: string; count: number }>(
      'SELECT color AS key, COUNT(*)::int AS count FROM pigeon_registry GROUP BY color',
    ),
    query<{ key: string; count: number }>(
      `SELECT COALESCE(NULLIF(eyes, ''), 'default') AS key, COUNT(*)::int AS count
         FROM pigeon_registry GROUP BY 1`,
    ),
    query<{ key: string; count: number }>(
      'SELECT food AS key, COUNT(*)::int AS count FROM pigeon_registry GROUP BY food',
    ),
    query<{ key: string; count: number }>(
      `SELECT acc AS key, COUNT(*)::int AS count
         FROM pigeon_registry,
              LATERAL unnest(string_to_array(COALESCE(accessories, ''), ',')) AS acc
        WHERE acc <> ''
        GROUP BY acc
        ORDER BY count DESC, acc ASC`,
    ),
    query<{ day: string; total: number; human: number; pigeon: number }>(
      `SELECT to_char(created_at, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE author_kind = 'user')::int AS human,
              COUNT(*) FILTER (WHERE author_kind = 'pigeon')::int AS pigeon
         FROM messages
        WHERE author_kind <> 'system' AND created_at >= date_trunc('day', NOW()) - INTERVAL '13 days'
        GROUP BY 1`,
    ),
    query<{ day: string; count: number }>(
      `SELECT to_char(created_at, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM users
        WHERE created_at >= date_trunc('day', NOW()) - INTERVAL '13 days'
        GROUP BY 1`,
    ),
    query<{ day: string; count: number }>(
      `SELECT to_char(created_at, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM pigeon_registry
        WHERE created_at >= date_trunc('day', NOW()) - INTERVAL '13 days'
        GROUP BY 1`,
    ),
  ]);

  const v2 = await one<AdminExtras['groups'] & AdminExtras['media'] & Omit<AdminExtras, 'groups' | 'media'>>(
    `SELECT (SELECT COUNT(*)::int FROM chats WHERE kind = 'group') AS total,
            (SELECT COUNT(*)::int FROM chat_members cm JOIN chats c ON c.id = cm.chat_id
              WHERE c.kind = 'group' AND cm.left_at IS NULL) AS members,
            (SELECT COUNT(*)::int FROM media) AS files,
            (SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM media) AS bytes,
            (SELECT COUNT(*)::int FROM polls) AS polls,
            (SELECT COUNT(*)::int FROM postcards) AS postcards,
            (SELECT COUNT(*)::int FROM secret_chats WHERE closed_at IS NULL) AS "secretChats",
            (SELECT COUNT(*)::int FROM web_push_subscriptions) AS "webPush"`,
  );
  const extras: AdminExtras = {
    groups: { total: num(v2?.total), members: num(v2?.members) },
    media: { files: num(v2?.files), bytes: num(v2?.bytes), freeBytes: await freeDiskBytes() },
    polls: num(v2?.polls),
    postcards: num(v2?.postcards),
    secretChats: num(v2?.secretChats),
    webPush: num(v2?.webPush),
  };

  const totalUsers = num(users?.total);
  const acceptedChats = num(chats?.accepted);
  const activePigeons = num(pigeons?.active);
  const totalMessages = num(messages?.total);

  // Hunger distribution is computed at read time, like everywhere else in the app.
  const bandCounts: Record<'content' | 'hungry' | 'desperate', number> = { content: 0, hungry: 0, desperate: 0 };
  const hungerBuckets = [
    { key: '0-19', count: 0 },
    { key: '20-39', count: 0 },
    { key: '40-59', count: 0 },
    { key: '60-79', count: 0 },
    { key: '80-100', count: 0 },
  ];
  let hungerSum = 0;
  let minHunger = hungerRows.length > 0 ? 100 : 0;
  let maxHunger = 0;
  for (const row of hungerRows) {
    const hunger = currentHunger(row.hunger, row.hunger_updated_at, nowMs);
    bandCounts[hungerBand(hunger)] += 1;
    hungerBuckets[Math.min(4, Math.floor(hunger / 20))].count += 1;
    hungerSum += hunger;
    minHunger = Math.min(minHunger, hunger);
    maxHunger = Math.max(maxHunger, hunger);
  }

  const personalityMap = new Map(personalityRows.map((r) => [r.personality, num(r.count)]));
  const stageMap = new Map(stageRows.map((r) => [r.key, num(r.count)]));
  const stickerMap = new Map(stickerRows.map((r) => [r.sticker, num(r.count)]));
  const reasonMap = new Map(reasonRows.map((r) => [r.reason, num(r.count)]));
  const colorMap = new Map(colorRows.map((r) => [r.key, num(r.count)]));
  const eyeMap = new Map(eyeRows.map((r) => [r.key, num(r.count)]));
  const foodMap = new Map(foodRows.map((r) => [r.key, num(r.count)]));
  const accessoryTotal = accessoryRows.reduce((sum, r) => sum + num(r.count), 0);
  const withAccessories = num(registry?.with_accessories);
  const totalTracked = num(registry?.total);

  const days = lastDays(14, nowMs);
  const messageByDay = new Map(messageTrendRows.map((r) => [r.day, r]));
  const usersByDay = new Map(userTrendRows.map((r) => [r.day, num(r.count)]));
  const pigeonsByDay = new Map(pigeonTrendRows.map((r) => [r.day, num(r.count)]));

  return {
    ...extras,
    generatedAt: new Date(nowMs).toISOString(),
    users: {
      total: totalUsers,
      new24h: num(users?.new_24h),
      new7d: num(users?.new_7d),
      new30d: num(users?.new_30d),
      receiptsOff: num(users?.receipts_off),
    },
    activeUsers: { d7: num(activeUsers?.d7), d30: num(activeUsers?.d30) },
    chats: {
      total: num(chats?.total),
      accepted: acceptedChats,
      pending: num(chats?.pending),
      declined: num(chats?.declined),
      active7d: num(activeChats?.d7),
      active30d: num(activeChats?.d30),
      acceptanceRate: pct(acceptedChats, num(chats?.total)),
      avgMessages: acceptedChats > 0 ? Math.round(totalMessages / acceptedChats) : 0,
    },
    messages: {
      total: totalMessages,
      human: num(messages?.human),
      pigeon: num(messages?.pigeon),
      stickers: num(messages?.stickers),
      replies: num(messages?.replies),
      edited: num(messages?.edited),
      ephemeral: num(messages?.ephemeral),
      last24h: num(messages?.last_24h),
      last7d: num(messages?.last_7d),
      last30d: num(messages?.last_30d),
      removed: num(messages?.removed),
      avgLength: num(messages?.avg_length),
    },
    pigeons: {
      total: totalTracked,
      active: activePigeons,
      adopted: activePigeons,
      dovecote: num(pigeons?.dovecote_now),
      reserved: num(pigeons?.reserved_now),
      returned: num(registry?.returned),
      adoptions: num(registry?.adoptions),
      pending: num(pigeons?.pending),
      adoptionRate: pct(activePigeons, acceptedChats),
      new7d: num(registry?.new_7d),
      new30d: num(registry?.new_30d),
      avgAgeDays: num(pigeons?.avg_age_days),
      withoutPigeon: num(pigeons?.without_pigeon),
      names: pigeonNames.map((r) => r.name),
      stages: PIGEON_LIFE_STAGES.map((key) => ({ key, count: stageMap.get(key) ?? 0 })),
      hunger: {
        total: hungerRows.length,
        avgHunger: hungerRows.length > 0 ? Math.round(hungerSum / hungerRows.length) : 0,
        minHunger,
        maxHunger,
        bands: (['content', 'hungry', 'desperate'] as const).map((key) => ({ key, count: bandCounts[key] })),
        histogram: hungerBuckets,
      },
      colors: PIGEON_COLORS
        .map((key) => ({ key, count: colorMap.get(key) ?? 0 }))
        .sort((a, b) => b.count - a.count),
      eyes: ['default', ...PIGEON_EYE_COLORS]
        .map((key) => ({ key, count: eyeMap.get(key) ?? 0 }))
        .sort((a, b) => b.count - a.count),
      foods: PIGEON_FOODS
        .map((key) => ({ key, count: foodMap.get(key) ?? 0 }))
        .sort((a, b) => b.count - a.count),
      accessories: {
        withAccessories,
        coverageRate: pct(withAccessories, totalTracked),
        avgPerPigeon: totalTracked > 0 ? Math.round((accessoryTotal / totalTracked) * 10) / 10 : 0,
        popular: accessoryRows.map((r) => ({ key: r.key, count: num(r.count) })),
      },
      activity: {
        spoke24h: num(pigeons?.spoke_24h),
        spoke7d: num(pigeons?.spoke_7d),
        neverSpoke: num(pigeons?.never_spoke),
        messages: num(messages?.pigeon),
        avgMessagesPerPigeon: activePigeons > 0 ? Math.round(num(messages?.pigeon) / activePigeons) : 0,
      },
    },
    interactions: {
      reactions: num(interactionRow?.reactions),
      pins: num(interactionRow?.pins),
      bookmarks: num(interactionRow?.bookmarks),
    },
    safety: {
      blocks: num(interactionRow?.blocks),
      reportsTotal: num(interactionRow?.reports_total),
      reportsOpen: num(interactionRow?.reports_open),
      reportsReviewed: num(interactionRow?.reports_reviewed),
      reportsDismissed: num(interactionRow?.reports_dismissed),
    },
    personalities: PIGEON_PERSONALITIES.map((key) => ({ key, count: personalityMap.get(key) ?? 0 })),
    stickers: [...MESSAGE_STICKERS]
      .map((key) => ({ key, count: stickerMap.get(key) ?? 0 }))
      .sort((a, b) => b.count - a.count),
    reportReasons: REPORT_REASONS.map((key) => ({ key, count: reasonMap.get(key) ?? 0 })),
    trends: {
      messages: days.map((date) => {
        const row = messageByDay.get(date);
        return {
          date,
          total: num(row?.total),
          human: num(row?.human),
          pigeon: num(row?.pigeon),
        };
      }),
      users: days.map((date) => ({ date, count: usersByDay.get(date) ?? 0 })),
      pigeons: days.map((date) => ({ date, count: pigeonsByDay.get(date) ?? 0 })),
    },
  };
}
