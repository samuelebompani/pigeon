import { avatarUrl, type UserRow } from './auth';
import { query, toIsoRequired } from './db';
import { mediaUrl } from './media';

/**
 * GDPR art. 15/20: everything tied to the account. Sealed letters are not in it: the server
 * only has ciphertext it cannot read. File links are signed and work for about an hour.
 */
export async function buildExport(user: UserRow) {
  const messages = await query<{
    id: number; chat_id: number; content: string; sticker: string | null;
    created_at: Date; updated_at: Date; edited_at: Date | null;
    deleted_at: Date | null; expires_at: Date | null; voice_duration_ms: number | null;
    media_id: number | null; media_kind: string | null; file_name: string | null;
    question: string | null; options: string[] | null; design: string | null; arrives_at: Date | null;
  }>(
    `SELECT m.id, m.chat_id, m.content, m.sticker, m.created_at, m.updated_at, m.edited_at,
            m.deleted_at, m.expires_at, CASE WHEN md.kind = 'voice' THEN md.duration_ms END AS voice_duration_ms,
            m.media_id, md.kind AS media_kind, md.file_name, pl.question, pl.options, pc.design, pc.arrives_at
       FROM messages m
       JOIN chats c ON c.id = m.chat_id AND c.kind <> 'secret'
       LEFT JOIN media md ON md.id = m.media_id
       LEFT JOIN polls pl ON pl.message_id = m.id
       LEFT JOIN postcards pc ON pc.message_id = m.id
      WHERE m.user_id = $1 ORDER BY m.id`,
    [user.id],
  );
  // The same rules as in the app: nothing from chats left behind, no peeking at flying postcards.
  const bookmarks = await query<{ partner: string; content: string; sticker: string | null; created_at: Date }>(
    `SELECT COALESCE(partner.username, c.title) AS partner, m.sticker, m.created_at,
            CASE WHEN pc.message_id IS NOT NULL AND pc.landed_at IS NULL AND m.user_id IS DISTINCT FROM $1
                 THEN '' ELSE m.content END AS content
       FROM message_bookmarks mb
       JOIN messages m ON m.id = mb.message_id
       JOIN chats c ON c.id = m.chat_id
       JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = $1 AND cm.left_at IS NULL AND m.id >= cm.visible_from_id
       LEFT JOIN postcards pc ON pc.message_id = m.id
       LEFT JOIN users partner ON partner.id = CASE WHEN c.user_a_id = $1 THEN c.user_b_id ELSE c.user_a_id END
      WHERE mb.user_id = $1 AND c.kind <> 'secret' ORDER BY mb.created_at`,
    [user.id],
  );
  const groups = await query<{ chat_id: number; title: string; role: string; joined_at: Date; left_at: Date | null }>(
    `SELECT cm.chat_id, c.title, cm.role, cm.joined_at, cm.left_at
       FROM chat_members cm JOIN chats c ON c.id = cm.chat_id
      WHERE cm.user_id = $1 AND c.kind = 'group' ORDER BY cm.joined_at`,
    [user.id],
  );
  const reactions = await query<{ message_id: number; emoji: string; created_at: Date }>(
    'SELECT message_id, emoji, created_at FROM message_reactions WHERE user_id = $1 ORDER BY created_at',
    [user.id],
  );
  const votes = await query<{ question: string; choice: string }>(
    `SELECT p.question, p.options->>(v.option_index::int) AS choice
       FROM poll_votes v JOIN polls p ON p.message_id = v.message_id WHERE v.user_id = $1 ORDER BY v.message_id`,
    [user.id],
  );
  const games = await query<{ game: string; score: number; created_at: Date }>(
    'SELECT game, score, created_at FROM game_scores WHERE user_id = $1 ORDER BY id',
    [user.id],
  );
  const blocks = await query<{ username: string; created_at: Date }>(
    `SELECT u.username, b.created_at
       FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 ORDER BY b.created_at`,
    [user.id],
  );
  const reports = await query<{ reason: string; details: string; status: string; created_at: Date }>(
    'SELECT reason, details, status, created_at FROM reports WHERE reporter_id = $1 ORDER BY id',
    [user.id],
  );
  const pigeons = await query<{
    name: string | null; personality: string | null; color: string; eyes: string | null;
    food: string; accessories: string | null; hunger: number; stage: string; created_at: Date;
  }>(
    `SELECT name, personality, color, eyes, food, accessories, hunger, stage, created_at
       FROM pigeons WHERE requested_by = $1 ORDER BY id`,
    [user.id],
  );
  const sessions = await query<{ user_agent: string; created_at: Date; last_used_at: Date; expires_at: Date }>(
    `SELECT user_agent, created_at, last_used_at, expires_at
       FROM refresh_tokens WHERE user_id = $1 ORDER BY created_at`,
    [user.id],
  );

  return {
    format: 'pigeon-account-export',
    version: 2,
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      username: user.username,
      email: user.email,
      avatarEmoji: user.avatar_emoji,
      avatarColor: user.avatar_color,
      displayName: user.display_name,
      bio: user.bio,
      theme: user.theme,
      avatarUrl: avatarUrl(user.avatar_media_id, user.id),
      locale: user.locale,
      createdAt: toIsoRequired(user.created_at),
      termsVersion: user.terms_version,
      termsAcceptedAt: user.terms_accepted_at ? toIsoRequired(user.terms_accepted_at) : null,
      lastSeenAt: user.last_seen_at ? toIsoRequired(user.last_seen_at) : null,
      preferences: {
        notifyMessages: user.notify_messages,
        notifyPigeon: user.notify_pigeon,
        readReceipts: user.read_receipts,
        showLastSeen: user.show_last_seen,
      },
    },
    sessions: sessions.map((s) => ({
      userAgent: s.user_agent,
      createdAt: toIsoRequired(s.created_at),
      lastUsedAt: toIsoRequired(s.last_used_at),
      expiresAt: toIsoRequired(s.expires_at),
    })),
    messages: messages.map((m) => ({
      id: m.id,
      chatId: m.chat_id,
      content: m.content,
      sticker: m.sticker,
      createdAt: toIsoRequired(m.created_at),
      updatedAt: toIsoRequired(m.updated_at),
      editedAt: m.edited_at ? toIsoRequired(m.edited_at) : null,
      deletedAt: m.deleted_at ? toIsoRequired(m.deleted_at) : null,
      expiresAt: m.expires_at ? toIsoRequired(m.expires_at) : null,
      voiceDurationMs: m.voice_duration_ms,
      file: m.media_id ? { kind: m.media_kind, name: m.file_name, url: mediaUrl(m.media_id, user.id) } : null,
      poll: m.question ? { question: m.question, options: m.options } : null,
      postcard: m.design ? { design: m.design, arrivesAt: toIsoRequired(m.arrives_at as Date) } : null,
    })),
    bookmarks: bookmarks.map((b) => ({
      partner: b.partner,
      content: b.content,
      sticker: b.sticker,
      createdAt: toIsoRequired(b.created_at),
    })),
    groups: groups.map((g) => ({
      chatId: g.chat_id,
      title: g.title,
      role: g.role,
      joinedAt: toIsoRequired(g.joined_at),
      leftAt: g.left_at ? toIsoRequired(g.left_at) : null,
    })),
    reactions: reactions.map((r) => ({ messageId: r.message_id, emoji: r.emoji, createdAt: toIsoRequired(r.created_at) })),
    pollVotes: votes,
    gameScores: games.map((g) => ({ game: g.game, score: g.score, createdAt: toIsoRequired(g.created_at) })),
    blockedUsers: blocks.map((b) => ({ username: b.username, createdAt: toIsoRequired(b.created_at) })),
    reports: reports.map((r) => ({
      reason: r.reason,
      details: r.details,
      status: r.status,
      createdAt: toIsoRequired(r.created_at),
    })),
    pigeons: pigeons.map((p) => ({
      name: p.name,
      personality: p.personality,
      stage: p.stage,
      style: { color: p.color, eyes: p.eyes, food: p.food, accessories: p.accessories },
      hunger: p.hunger,
      createdAt: toIsoRequired(p.created_at),
    })),
  };
}
