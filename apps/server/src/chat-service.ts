import {
  currentHunger,
  MESSAGE_EDIT_WINDOW_S,
  normalizeAvatarId,
  pigeonStage,
  pigeonStyleFromRow,
  type ChatState,
  type ChatStatus,
  type ConversationSummary,
  type DovecotePigeon,
  type HomePayload,
  type Message,
  type MessageSearchItem,
  type PigeonState,
  type Reaction,
  type RequestSummary,
  type SearchResult,
} from '@pigeon/shared';
import { one, query, toIso, toIsoRequired } from './db';
import { publicUser, type UserRow } from './auth';
import { mediaUrl } from './media';
import { notFound } from './errors';

export type ChatRow = {
  id: number;
  user_a_id: number;
  user_b_id: number;
  status: ChatStatus;
  requested_by: number;
  accepted_at: Date | null;
  disappearing_seconds: number;
  created_at: Date;
};

export type PigeonRow = {
  id: number;
  chat_id: number;
  status: 'pending' | 'active';
  requested_by: number;
  name: string | null;
  personality: string | null;
  color: string;
  eyes: string | null;
  food: string;
  accessories: string | null;
  hunger: number;
  hunger_updated_at: Date;
  last_spoke_at: Date | null;
  stage: string;
  registry_id: number | null;
  created_at: Date;
};

/** A pigeon waiting in the shared dovecote. */
export type DovecoteRow = {
  id: number;
  name: string;
  personality: string;
  color: string;
  eyes: string | null;
  food: string;
  accessories: string | null;
  stage: string;
  origin: 'wild' | 'returned';
  registry_id: number | null;
  reserved_chat_id: number | null;
  reserved_at: Date | null;
  created_at: Date;
};

export type PigeonRequestWithCandidate = {
  requestedBy: number;
  createdAt: Date;
  candidate: DovecoteRow;
};

type PendingRow = {
  chat_id: number;
  r_requested_by: number;
  r_created_at: Date;
  d_id: number;
  d_name: string;
  d_personality: string;
  d_color: string;
  d_eyes: string | null;
  d_food: string;
  d_accessories: string | null;
  d_stage: string;
  d_origin: 'wild' | 'returned';
  d_registry_id: number | null;
  d_reserved_chat_id: number | null;
  d_reserved_at: Date | null;
  d_created_at: Date;
};

// One joined query gives us the pending request plus the pigeon it points at.
const PENDING_SELECT = `
  SELECT r.chat_id, r.requested_by AS r_requested_by, r.created_at AS r_created_at,
         d.id AS d_id, d.name AS d_name, d.personality AS d_personality,
         d.color AS d_color, d.eyes AS d_eyes, d.food AS d_food,
         d.accessories AS d_accessories, d.stage AS d_stage,
         d.origin AS d_origin, d.registry_id AS d_registry_id,
         d.reserved_chat_id AS d_reserved_chat_id,
         d.reserved_at AS d_reserved_at, d.created_at AS d_created_at
    FROM pigeon_requests r
    JOIN dovecote d ON d.id = r.dovecote_id
`;

function mapPendingRow(row: PendingRow): PigeonRequestWithCandidate {
  return {
    requestedBy: row.r_requested_by,
    createdAt: row.r_created_at,
    candidate: {
      id: row.d_id,
      name: row.d_name,
      personality: row.d_personality,
      color: row.d_color,
      eyes: row.d_eyes,
      food: row.d_food,
      accessories: row.d_accessories,
      stage: row.d_stage,
      origin: row.d_origin,
      registry_id: row.d_registry_id,
      reserved_chat_id: row.d_reserved_chat_id,
      reserved_at: row.d_reserved_at,
      created_at: row.d_created_at,
    },
  };
}

export function dovecotePayload(row: DovecoteRow): DovecotePigeon {
  return {
    id: row.id,
    name: row.name,
    personality: row.personality as DovecotePigeon['personality'],
    style: pigeonStyleFromRow(row as unknown as Record<string, unknown>),
    stage: pigeonStage(row.stage),
    origin: row.origin,
  };
}

export function pigeonPayload(
  row: PigeonRow | null,
  pending: PigeonRequestWithCandidate | null,
  meId: number,
  nowMs = Date.now(),
): PigeonState | null {
  const candidate = pending ? dovecotePayload(pending.candidate) : null;
  const pendingState = pending && candidate
    ? {
        requestedByMe: pending.requestedBy === meId,
        candidate,
        replacesActive: Boolean(row && row.status === 'active'),
      }
    : null;

  if (row && row.status === 'active') {
    return {
      status: 'active',
      requestedByMe: row.requested_by === meId,
      name: row.name,
      personality: (row.personality ?? null) as PigeonState['personality'],
      hunger: currentHunger(row.hunger, row.hunger_updated_at, nowMs),
      style: pigeonStyleFromRow(row as unknown as Record<string, unknown>),
      stage: pigeonStage(row.stage),
      pending: pendingState,
    };
  }
  // No active pigeon (or a legacy pending row): show the request itself.
  if (candidate && pendingState) {
    return {
      status: 'pending',
      requestedByMe: pendingState.requestedByMe,
      name: candidate.name,
      personality: candidate.personality,
      hunger: 0,
      style: candidate.style,
      stage: candidate.stage,
      pending: pendingState,
    };
  }
  return null;
}

export async function getPigeonRow(chatId: number): Promise<PigeonRow | null> {
  return one<PigeonRow>('SELECT * FROM pigeons WHERE chat_id = $1', [chatId]);
}

export async function getPigeonRequest(chatId: number): Promise<PigeonRequestWithCandidate | null> {
  const row = await one<PendingRow>(`${PENDING_SELECT} WHERE r.chat_id = $1`, [chatId]);
  return row ? mapPendingRow(row) : null;
}

export async function getPigeonState(chatId: number, meId: number, nowMs = Date.now()): Promise<PigeonState | null> {
  const [row, pending] = await Promise.all([getPigeonRow(chatId), getPigeonRequest(chatId)]);
  return pigeonPayload(row, pending, meId, nowMs);
}

export async function getChatRow(chatId: number): Promise<ChatRow | null> {
  return one<ChatRow>('SELECT * FROM chats WHERE id = $1', [chatId]);
}

export async function getChatForUser(chatId: number, userId: number): Promise<{ chat: ChatRow; partner: UserRow }> {
  const chat = await getChatRow(chatId);
  if (!chat || (chat.user_a_id !== userId && chat.user_b_id !== userId)) {
    throw notFound('chat.not_found');
  }
  const partnerId = chat.user_a_id === userId ? chat.user_b_id : chat.user_a_id;
  const partner = await one<UserRow>('SELECT * FROM users WHERE id = $1', [partnerId]);
  if (!partner) throw notFound('chat.not_found');
  return { chat, partner };
}

export function participantIds(chat: ChatRow): [number, number] {
  return [chat.user_a_id, chat.user_b_id];
}

export function partnerIdOf(chat: ChatRow, userId: number): number {
  return chat.user_a_id === userId ? chat.user_b_id : chat.user_a_id;
}

export async function blockFlags(me: number, other: number): Promise<{ byMe: boolean; byThem: boolean }> {
  const rows = await query<{ blocker_id: number }>(
    'SELECT blocker_id FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
    [me, other],
  );
  return {
    byMe: rows.some((r) => r.blocker_id === me),
    byThem: rows.some((r) => r.blocker_id === other),
  };
}

export async function isBlockedBetween(a: number, b: number): Promise<boolean> {
  const flags = await blockFlags(a, b);
  return flags.byMe || flags.byThem;
}

export async function countVisibleMessages(chatId: number): Promise<number> {
  const row = await one<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM messages
      WHERE chat_id = $1 AND deleted_at IS NULL AND expired_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())`,
    [chatId],
  );
  return row?.n ?? 0;
}

export type SendDeniedCode =
  | 'chat.blocked'
  | 'chat.not_participant'
  | 'chat.request_declined'
  | 'chat.accept_to_reply'
  | 'chat.request_already_sent'
  | 'chat.unavailable';

export function sendDeniedReason(
  chat: ChatRow,
  senderId: number,
  visibleCount: number,
  blocked: boolean,
): SendDeniedCode | null {
  if (blocked) return 'chat.blocked';
  if (senderId !== chat.user_a_id && senderId !== chat.user_b_id) return 'chat.not_participant';
  if (chat.status === 'declined') return 'chat.request_declined';
  if (chat.status === 'pending') {
    if (chat.requested_by !== senderId) return 'chat.accept_to_reply';
    if (visibleCount >= 1) return 'chat.request_already_sent';
    return null;
  }
  if (chat.status !== 'accepted') return 'chat.unavailable';
  return null;
}

// --- Messages ---------------------------------------------------------------

type MessageRow = {
  id: number;
  chat_id: number;
  user_id: number | null;
  content: string;
  sticker: string | null;
  forwarded: boolean;
  link_preview: Message['linkPreview'];
  media_id: number | null;
  md_id: number | null;
  md_mime: string | null;
  md_duration_ms: number | null;
  reply_to_id: number | null;
  created_at: Date;
  updated_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  expires_at: Date | null;
  expired_at: Date | null;
  r_id: number | null;
  r_user_id: number | null;
  r_content: string | null;
  r_sticker: string | null;
  r_media_id: number | null;
  r_deleted_at: Date | null;
  r_expired_at: Date | null;
  r_expires_at: Date | null;
  bookmarked: boolean;
  reactions: Array<{ emoji: string; userId: number }> | null;
};

const MESSAGE_SELECT = `
SELECT m.id, m.chat_id, m.user_id, m.content, m.sticker, m.forwarded, m.link_preview, m.media_id,
       md.id AS md_id, md.mime AS md_mime, md.duration_ms AS md_duration_ms,
       m.reply_to_id, m.created_at, m.updated_at, m.edited_at, m.deleted_at, m.expires_at, m.expired_at,
       r.id AS r_id, r.user_id AS r_user_id, r.content AS r_content, r.sticker AS r_sticker,
       r.media_id AS r_media_id,
       r.deleted_at AS r_deleted_at, r.expired_at AS r_expired_at, r.expires_at AS r_expires_at,
       EXISTS (SELECT 1 FROM message_bookmarks mb WHERE mb.message_id = m.id AND mb.user_id = $1) AS bookmarked,
       COALESCE((SELECT json_agg(json_build_object('emoji', rx.emoji, 'userId', rx.user_id) ORDER BY rx.created_at)
                   FROM message_reactions rx WHERE rx.message_id = m.id), '[]'::json) AS reactions
  FROM messages m
  LEFT JOIN messages r ON r.id = m.reply_to_id
  LEFT JOIN media md ON md.id = m.media_id
`;

function aggregateReactions(raw: Array<{ emoji: string; userId: number }> | null, viewerId: number): Reaction[] {
  const map = new Map<string, Reaction>();
  for (const item of raw ?? []) {
    const existing = map.get(item.emoji);
    if (existing) {
      existing.count += 1;
      if (item.userId === viewerId) existing.mine = true;
    } else {
      map.set(item.emoji, { emoji: item.emoji, count: 1, mine: item.userId === viewerId });
    }
  }
  return [...map.values()];
}

export function mapMessageRow(row: MessageRow, viewerId: number, nowMs = Date.now()): Message {
  const expiredNow = row.expired_at !== null || (row.expires_at !== null && new Date(row.expires_at).getTime() <= nowMs);
  const deleted = row.deleted_at !== null;
  const removed = deleted || expiredNow;

  let replyTo: Message['replyTo'] = null;
  if (row.r_id !== null) {
    const rRemoved = row.r_deleted_at !== null
      || row.r_expired_at !== null
      || (row.r_expires_at !== null && new Date(row.r_expires_at).getTime() <= nowMs);
    replyTo = {
      id: row.r_id,
      userId: row.r_user_id,
      content: rRemoved ? '' : (row.r_content ?? ''),
      sticker: rRemoved ? null : row.r_sticker,
      voice: !rRemoved && row.r_media_id !== null,
      deleted: rRemoved,
    };
  }

  return {
    id: row.id,
    chatId: row.chat_id,
    userId: row.user_id,
    content: removed ? '' : row.content,
    sticker: removed ? null : row.sticker,
    forwarded: Boolean(row.forwarded),
    linkPreview: removed ? null : (row.link_preview ?? null),
    voice:
      removed || row.md_id === null
        ? null
        : {
            mediaId: row.md_id,
            durationMs: row.md_duration_ms ?? 0,
            mime: row.md_mime ?? 'audio/webm',
            url: mediaUrl(row.md_id, viewerId),
          },
    replyToId: row.reply_to_id,
    replyTo,
    reactions: removed ? [] : aggregateReactions(row.reactions, viewerId),
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
    editedAt: toIso(row.edited_at),
    deletedAt: deleted ? toIsoRequired(row.deleted_at as Date) : null,
    expiresAt: toIso(row.expires_at),
    bookmarked: Boolean(row.bookmarked),
    canEdit: !removed && row.user_id === viewerId && !row.sticker && row.media_id === null
      && nowMs - new Date(row.created_at).getTime() <= MESSAGE_EDIT_WINDOW_S * 1000,
    canDelete: !removed && row.user_id === viewerId,
  };
}

const VISIBLE = `m.expired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > NOW())`;

export async function fetchMessageById(messageId: number, viewerId: number): Promise<Message | null> {
  const row = await one<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = $2`, [viewerId, messageId]);
  return row ? mapMessageRow(row, viewerId) : null;
}

export async function fetchLastMessages(chatId: number, viewerId: number, limit = 50): Promise<{ messages: Message[]; hasMore: boolean }> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.chat_id = $2 AND ${VISIBLE} ORDER BY m.id DESC LIMIT $3`,
    [viewerId, chatId, limit + 1],
  );
  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)).reverse();
  return { messages, hasMore };
}

export async function fetchMessagesAfter(chatId: number, viewerId: number, afterId: number, limit = 200): Promise<{ messages: Message[]; hasMore: boolean }> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.chat_id = $2 AND m.id > $3 AND ${VISIBLE} ORDER BY m.id ASC LIMIT $4`,
    [viewerId, chatId, afterId, limit + 1],
  );
  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId));
  return { messages, hasMore };
}

export async function fetchMessagesBefore(chatId: number, viewerId: number, beforeId: number, limit = 50): Promise<{ messages: Message[]; hasMore: boolean }> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.chat_id = $2 AND m.id < $3 AND ${VISIBLE} ORDER BY m.id DESC LIMIT $4`,
    [viewerId, chatId, beforeId, limit + 1],
  );
  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)).reverse();
  return { messages, hasMore };
}

export async function fetchPinnedMessage(chatId: number, viewerId: number): Promise<Message | null> {
  const row = await one<MessageRow>(
    `${MESSAGE_SELECT}
       JOIN chat_pins cp ON cp.message_id = m.id
      WHERE cp.chat_id = $2 AND ${VISIBLE} AND m.deleted_at IS NULL`,
    [viewerId, chatId],
  );
  return row ? mapMessageRow(row, viewerId) : null;
}

export async function searchMessages(chatId: number, viewerId: number, search: string): Promise<Message[]> {
  const escaped = search.replace(/[!%_]/g, (ch) => `!${ch}`);
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.chat_id = $2 AND ${VISIBLE} AND m.deleted_at IS NULL
        AND m.content ILIKE $3 ESCAPE '!'
      ORDER BY m.id DESC LIMIT 50`,
    [viewerId, chatId, `%${escaped}%`],
  );
  return rows.map((r) => mapMessageRow(r, viewerId));
}

/** Full-text-ish search across every conversation of the viewer (newest first). */
export async function searchAllMessages(viewerId: number, search: string): Promise<MessageSearchItem[]> {
  const escaped = search.replace(/[!%_]/g, (ch) => `!${ch}`);
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.chat_id IN (SELECT id FROM chats WHERE user_a_id = $1 OR user_b_id = $1)
        AND ${VISIBLE} AND m.deleted_at IS NULL
        AND m.content ILIKE $2 ESCAPE '!'
      ORDER BY m.id DESC LIMIT 50`,
    [viewerId, `%${escaped}%`],
  );
  const partners = new Map<number, UserRow>();
  const items: MessageSearchItem[] = [];
  for (const row of rows) {
    const chat = await getChatRow(row.chat_id);
    if (!chat) continue;
    const partnerId = partnerIdOf(chat, viewerId);
    let partner = partners.get(partnerId);
    if (!partner) {
      const found = await one<UserRow>('SELECT * FROM users WHERE id = $1', [partnerId]);
      if (!found) continue;
      partner = found;
      partners.set(partnerId, found);
    }
    items.push({ chatId: chat.id, partner: publicUser(partner), message: mapMessageRow(row, viewerId) });
  }
  return items;
}

// --- Chat state -------------------------------------------------------------

export async function buildChatState(chat: ChatRow, partner: UserRow, meId: number): Promise<ChatState> {
  const nowMs = Date.now();
  const flags = await blockFlags(meId, partner.id);
  const blocked = flags.byMe || flags.byThem;
  const visibleCount = await countVisibleMessages(chat.id);
  const denied = sendDeniedReason(chat, meId, visibleCount, blocked);
  const pending = !blocked && chat.status === 'pending';
  const isRequester = chat.requested_by === meId;

  const [{ messages, hasMore }, pinned, pigeonRow, pigeonRequest] = await Promise.all([
    fetchLastMessages(chat.id, meId, 50),
    fetchPinnedMessage(chat.id, meId),
    getPigeonRow(chat.id),
    getPigeonRequest(chat.id),
  ]);

  const reads = await query<{ user_id: number; last_read_message_id: number }>(
    'SELECT user_id, last_read_message_id FROM chat_reads WHERE chat_id = $1 AND user_id = ANY($2::int[])',
    [chat.id, [meId, partner.id]],
  );
  const myRead = reads.find((r) => r.user_id === meId)?.last_read_message_id ?? 0;
  const partnerRead = reads.find((r) => r.user_id === partner.id)?.last_read_message_id ?? 0;

  let firstUnreadId: number | null = null;
  if (chat.status === 'accepted') {
    const row = await one<{ id: number | null }>(
      `SELECT MIN(m.id) AS id FROM messages m
        WHERE m.chat_id = $1 AND m.id > $2 AND m.user_id = $3 AND ${VISIBLE} AND m.deleted_at IS NULL`,
      [chat.id, myRead, partner.id],
    );
    firstUnreadId = row?.id ?? null;
  }

  return {
    chatId: chat.id,
    status: blocked ? 'blocked' : chat.status,
    rawStatus: chat.status,
    requestedByMe: isRequester,
    canSend: denied === null,
    sendBlockReason: denied,
    canAccept: pending && !isRequester,
    canDecline: pending && !isRequester,
    canCancel: pending && isRequester,
    blockedByMe: flags.byMe,
    blockedByThem: flags.byThem,
    disappearingSeconds: chat.disappearing_seconds,
    partner: {
      ...publicUser(partner),
      readReceipts: partner.read_receipts,
      // Presence is only shared inside an active, non-blocked conversation.
      lastSeenAt:
        chat.status === 'accepted' && !blocked && partner.show_last_seen
          ? toIso(partner.last_seen_at)
          : null,
    },
    messages,
    hasMore,
    pinned,
    partnerReadMessageId: partner.read_receipts ? partnerRead : 0,
    firstUnreadId,
    pigeon: pigeonPayload(pigeonRow, pigeonRequest, meId, nowMs),
  };
}

// --- Home -------------------------------------------------------------------

type ConversationRow = {
  chat_id: number;
  disappearing_seconds: number;
  created_at: Date;
  partner_id: number;
  username: string;
  avatar_emoji: string;
  avatar_color: string;
  unread: number;
  p_id: number | null;
  p_status: 'pending' | 'active' | null;
  p_requested_by: number | null;
  p_name: string | null;
  p_personality: string | null;
  p_color: string | null;
  p_eyes: string | null;
  p_food: string | null;
  p_accessories: string | null;
  p_hunger: number | null;
  p_hunger_updated_at: Date | null;
  p_stage: string | null;
  p_created_at: Date | null;
};

export async function buildHome(meId: number, nowMs = Date.now()): Promise<HomePayload> {
  const convRows = await query<ConversationRow>(
    `SELECT c.id AS chat_id, c.disappearing_seconds, c.created_at,
            u.id AS partner_id, u.username, u.avatar_emoji, u.avatar_color,
            (SELECT COUNT(*)::int FROM messages m
              WHERE m.chat_id = c.id AND m.deleted_at IS NULL AND m.expired_at IS NULL
                AND (m.expires_at IS NULL OR m.expires_at > NOW())
                AND m.id > COALESCE(r.last_read_message_id, 0)
                AND (m.user_id IS NULL OR m.user_id <> $1)) AS unread,
            p.id AS p_id, p.status AS p_status, p.requested_by AS p_requested_by, p.name AS p_name,
            p.personality AS p_personality, p.color AS p_color, p.eyes AS p_eyes, p.food AS p_food,
            p.accessories AS p_accessories, p.hunger AS p_hunger,
            p.hunger_updated_at AS p_hunger_updated_at, p.stage AS p_stage,
            p.created_at AS p_created_at
       FROM chats c
       JOIN users u ON u.id = CASE WHEN c.user_a_id = $1 THEN c.user_b_id ELSE c.user_a_id END
       LEFT JOIN pigeons p ON p.chat_id = c.id
       LEFT JOIN chat_reads r ON r.chat_id = c.id AND r.user_id = $1
      WHERE c.status = 'accepted'
        AND (c.user_a_id = $1 OR c.user_b_id = $1)
        AND NOT EXISTS (
              SELECT 1 FROM blocks b
               WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                  OR (b.blocker_id = u.id AND b.blocked_id = $1))
      ORDER BY c.created_at DESC
      LIMIT 100`,
    [meId],
  );

  const chatIds = convRows.map((r) => r.chat_id);
  const lastMessages = new Map<number, Message>();
  if (chatIds.length > 0) {
    const rows = await query<MessageRow>(
      `${MESSAGE_SELECT}
        WHERE m.id IN (
          SELECT DISTINCT ON (m2.chat_id) m2.id FROM messages m2
           WHERE m2.chat_id = ANY($2::int[]) AND m2.expired_at IS NULL
             AND (m2.expires_at IS NULL OR m2.expires_at > NOW())
           ORDER BY m2.chat_id, m2.id DESC
        )`,
      [meId, chatIds],
    );
    for (const row of rows) lastMessages.set(row.chat_id, mapMessageRow(row, meId, nowMs));
  }

  const pendingByChat = new Map<number, PigeonRequestWithCandidate>();
  if (chatIds.length > 0) {
    const pendingRows = await query<PendingRow>(`${PENDING_SELECT} WHERE r.chat_id = ANY($1::int[])`, [chatIds]);
    for (const pending of pendingRows) pendingByChat.set(pending.chat_id, mapPendingRow(pending));
  }

  const conversations: ConversationSummary[] = convRows.map((row) => {
    const last = lastMessages.get(row.chat_id) ?? null;
    const lastActivity = last
      ? (last.deletedAt ? last.updatedAt : last.createdAt)
      : toIsoRequired(row.created_at);
    const pigeonRow: PigeonRow | null = row.p_id === null || row.p_status === null
      ? null
      : {
          id: row.p_id,
          chat_id: row.chat_id,
          status: row.p_status,
          requested_by: row.p_requested_by ?? 0,
          name: row.p_name,
          personality: row.p_personality,
          color: row.p_color ?? 'grigio',
          eyes: row.p_eyes,
          food: row.p_food ?? 'panettone',
          accessories: row.p_accessories,
          hunger: row.p_hunger ?? 0,
          hunger_updated_at: row.p_hunger_updated_at ?? new Date(),
          last_spoke_at: null,
          stage: row.p_stage ?? 'adult',
          registry_id: null,
          created_at: row.p_created_at ?? new Date(),
        };
    const pigeon: PigeonState | null = row.p_id === null && !pendingByChat.has(row.chat_id)
      ? null
      : pigeonPayload(pigeonRow, pendingByChat.get(row.chat_id) ?? null, meId, nowMs);
    return {
      chatId: row.chat_id,
      partner: {
        id: row.partner_id,
        username: row.username,
        avatarEmoji: normalizeAvatarId(row.avatar_emoji),
        avatarColor: row.avatar_color,
      },
      lastMessage: last,
      unread: row.unread,
      lastActivity,
      pigeon,
      disappearingSeconds: row.disappearing_seconds,
    };
  });
  conversations.sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));

  const requestRows = await query<{
    chat_id: number;
    requested_by: number;
    created_at: Date;
    partner_id: number;
    username: string;
    avatar_emoji: string;
    avatar_color: string;
    preview: string | null;
  }>(
    `SELECT c.id AS chat_id, c.requested_by, c.created_at,
            u.id AS partner_id, u.username, u.avatar_emoji, u.avatar_color,
            (SELECT m.content FROM messages m
              WHERE m.chat_id = c.id AND m.deleted_at IS NULL AND m.expired_at IS NULL
                AND (m.expires_at IS NULL OR m.expires_at > NOW())
              ORDER BY m.id ASC LIMIT 1) AS preview
       FROM chats c
       JOIN users u ON u.id = CASE WHEN c.user_a_id = $1 THEN c.user_b_id ELSE c.user_a_id END
      WHERE c.status = 'pending'
        AND (c.user_a_id = $1 OR c.user_b_id = $1)
        AND NOT EXISTS (
              SELECT 1 FROM blocks b
               WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                  OR (b.blocker_id = u.id AND b.blocked_id = $1))
      ORDER BY c.created_at DESC
      LIMIT 50`,
    [meId],
  );

  const toRequest = (row: (typeof requestRows)[number]): RequestSummary => ({
    chatId: row.chat_id,
    partner: {
      id: row.partner_id,
      username: row.username,
      avatarEmoji: normalizeAvatarId(row.avatar_emoji),
      avatarColor: row.avatar_color,
    },
    requestedByMe: row.requested_by === meId,
    preview: row.preview,
    requestedAt: toIsoRequired(row.created_at),
  });

  const incoming = requestRows.filter((r) => r.requested_by !== meId).map(toRequest);
  const outgoing = requestRows.filter((r) => r.requested_by === meId).map(toRequest);

  return {
    conversations,
    incoming,
    outgoing,
    totalUnread: conversations.reduce((sum, c) => sum + c.unread, 0),
  };
}

export async function searchCandidate(meId: number, username: string): Promise<SearchResult | null> {
  const row = await one<{
    id: number;
    username: string;
    avatar_emoji: string;
    avatar_color: string;
    chat_id: number | null;
    chat_status: ChatStatus | null;
    requested_by: number | null;
  }>(
    `SELECT u.id, u.username, u.avatar_emoji, u.avatar_color,
            c.id AS chat_id, c.status AS chat_status, c.requested_by
       FROM users u
       LEFT JOIN chats c ON c.user_a_id = LEAST(u.id, $1) AND c.user_b_id = GREATEST(u.id, $1)
      WHERE LOWER(u.username) = LOWER($2) AND u.id <> $1
      LIMIT 1`,
    [meId, username],
  );
  if (!row) return null;
  const flags = await blockFlags(meId, row.id);
  return {
    user: {
      id: row.id,
      username: row.username,
      avatarEmoji: normalizeAvatarId(row.avatar_emoji),
      avatarColor: row.avatar_color,
    },
    chat: row.chat_id !== null && row.chat_status !== null
      ? { id: row.chat_id, status: row.chat_status, requestedByMe: row.requested_by === meId }
      : null,
    blocked: flags.byMe || flags.byThem,
  };
}
