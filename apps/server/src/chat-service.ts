import {
  currentHunger,
  MESSAGE_EDIT_WINDOW_S,
  pigeonStage,
  pigeonStyleFromRow,
  seasonalStyle,
  type ChatKind,
  type ChatMember,
  type ChatReceipts,
  type ChatSettings,
  type ChatStateV2,
  type ChatStatus,
  type ConversationV2,
  type DovecotePigeon,
  type GroupInfo,
  type HomePayloadV2,
  type MemberRole,
  type Message,
  type MessageHitV2,
  type MessageV2,
  type PigeonState,
  type PostcardDesign,
  type Reaction,
  type RequestSummary,
  type SearchResult,
  type Souvenir,
  type SystemEvent,
  type UserV2,
} from '@pigeon/shared';
import { one, query, toIso, toIsoRequired } from './db';
import { avatarUrl, toUserV2, type UserCardRow, type UserRow } from './auth';
import { mediaAttachment, mediaUrl, type MediaRow } from './media';
import { forbidden, notFound } from './errors';
import { isOnline } from './realtime';

export type ChatRow = {
  id: number;
  kind: ChatKind;
  /** Set for direct and secret chats, null for groups. */
  user_a_id: number | null;
  user_b_id: number | null;
  status: ChatStatus;
  requested_by: number | null;
  accepted_at: Date | null;
  disappearing_seconds: number;
  title: string | null;
  description: string;
  avatar_media_id: number | null;
  invite_code: string | null;
  created_at: Date;
};

export type MemberRow = {
  chat_id: number;
  user_id: number;
  role: MemberRole;
  joined_at: Date;
  left_at: Date | null;
  /** First message this member may see: history from before they joined stays private. */
  visible_from_id: number;
  muted_until: Date | null;
  archived: boolean;
  pinned_at: Date | null;
  marked_unread: boolean;
  delivered_message_id: number;
};

export type PigeonRow = {
  id: number;
  chat_id: number;
  status: 'pending' | 'active';
  /** Null once the account that adopted it is gone. */
  requested_by: number | null;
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
  xp: number;
  kept: string[];
  scenery: string;
  last_petted_at: Date | null;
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
    style: seasonalStyle(pigeonStyleFromRow(row as unknown as Record<string, unknown>)),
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
      style: seasonalStyle(pigeonStyleFromRow(row as unknown as Record<string, unknown>)),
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

export type ChatAccess = { chat: ChatRow; member: MemberRow; partner: UserRow | null };

/**
 * The access check for everything about a chat: 404 unless the user is a current member.
 * `partner` is null for groups. Secret chats have their own routes, so they are
 * reported as missing unless the caller asks for them.
 */
export async function getChatForUser(
  chatId: number,
  userId: number,
  opts: { allowSecret?: boolean } = {},
): Promise<ChatAccess> {
  const [chat, member] = await Promise.all([
    getChatRow(chatId),
    one<MemberRow>('SELECT * FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND left_at IS NULL', [chatId, userId]),
  ]);
  if (!chat || !member || (chat.kind === 'secret' && !opts.allowSecret)) throw notFound('chat.not_found');
  if (chat.kind === 'group') return { chat, member, partner: null };
  const partner = await one<UserRow>('SELECT * FROM users WHERE id = $1', [partnerIdOf(chat, userId)]);
  if (!partner) throw notFound('chat.not_found');
  return { chat, member, partner };
}

/** Everybody currently in the chat (left members excluded). */
export async function memberIds(chatId: number): Promise<number[]> {
  const rows = await query<{ user_id: number }>(
    'SELECT user_id FROM chat_members WHERE chat_id = $1 AND left_at IS NULL ORDER BY user_id',
    [chatId],
  );
  return rows.map((row) => row.user_id);
}

export function requireRole(member: MemberRow, ...roles: MemberRole[]): void {
  if (!roles.includes(member.role)) throw forbidden('group.admin_required');
}

/** The other person of a direct or secret chat; null for groups. */
export function partnerIdOf(chat: ChatRow, userId: number): number | null {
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

/** Blocks are between two people: always false for a group, whose pair is null. */
export async function isBlockedBetween(a: number | null, b: number | null): Promise<boolean> {
  if (a === null || b === null) return false;
  const flags = await blockFlags(a, b);
  return flags.byMe || flags.byThem;
}

/** Messages people wrote in a chat, deleted ones too: taking a request back must not allow another one. */
export async function countWrittenMessages(chatId: number): Promise<number> {
  const row = await one<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM messages WHERE chat_id = $1 AND author_kind = 'user'`,
    [chatId],
  );
  return row?.n ?? 0;
}

export type SendDeniedCode =
  | 'chat.blocked'
  | 'chat.request_declined'
  | 'chat.accept_to_reply'
  | 'chat.request_already_sent'
  | 'chat.unavailable';

/** Why a member may not write right now. `writtenCount` only matters while the request is pending. */
export function sendDeniedReason(
  chat: ChatRow,
  senderId: number,
  writtenCount: number,
  blocked: boolean,
): SendDeniedCode | null {
  if (blocked) return 'chat.blocked';
  if (chat.status === 'declined') return 'chat.request_declined';
  if (chat.status === 'pending') {
    if (chat.requested_by !== senderId) return 'chat.accept_to_reply';
    if (writtenCount >= 1) return 'chat.request_already_sent';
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
  author_kind: MessageV2['authorKind'];
  client_id: string | null;
  system_event: SystemEvent | null;
  mentions: number[];
  content: string;
  sticker: string | null;
  forwarded: boolean;
  link_preview: Message['linkPreview'];
  created_at: Date;
  updated_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  expires_at: Date | null;
  expired_at: Date | null;
  author: UserCardRow | null;
  media: Omit<MediaRow, 'user_id' | 'storage_key'> | null;
  poll: { question: string; options: string[]; multiple: boolean; closed: boolean; pick: number | null } | null;
  votes: Array<{ o: number; u: number }> | null;
  pc_design: PostcardDesign | null;
  pc_departs_at: Date;
  pc_arrives_at: Date;
  pc_landed_at: Date | null;
  pc_souvenir: Souvenir | null;
  reply_to_id: number | null;
  r_id: number | null;
  r_user_id: number | null;
  r_author_kind: MessageV2['authorKind'];
  r_author_name: string | null;
  r_content: string;
  r_sticker: string | null;
  r_media_kind: MediaRow['kind'] | null;
  r_poll_question: string | null;
  r_flying: boolean;
  r_deleted_at: Date | null;
  r_expired_at: Date | null;
  r_expires_at: Date | null;
  bookmarked: boolean;
  visible_from: number;
  reactions: Array<{ emoji: string; userId: number }> | null;
};

const NOT_EXPIRED = 'm.expired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > NOW())';

// $1 is always the viewer. Everything a message needs comes from this one query.
const MESSAGE_SELECT = `
SELECT m.id, m.chat_id, m.user_id, m.author_kind, m.client_id, m.system_event, m.mentions,
       m.content, m.sticker, m.forwarded, m.link_preview,
       m.created_at, m.updated_at, m.edited_at, m.deleted_at, m.expires_at, m.expired_at,
       CASE WHEN au.id IS NOT NULL THEN json_build_object('id', au.id, 'username', au.username,
         'avatar_emoji', au.avatar_emoji, 'avatar_color', au.avatar_color,
         'display_name', au.display_name, 'avatar_media_id', au.avatar_media_id) END AS author,
       CASE WHEN md.id IS NOT NULL THEN json_build_object('id', md.id, 'kind', md.kind, 'mime', md.mime,
         'size_bytes', md.size_bytes, 'duration_ms', md.duration_ms, 'width', md.width, 'height', md.height,
         'file_name', md.file_name, 'thumb_key', md.thumb_key) END AS media,
       CASE WHEN pl.message_id IS NOT NULL THEN json_build_object('question', pl.question, 'options', pl.options,
         'multiple', pl.multiple, 'closed', pl.closed_at IS NOT NULL, 'pick', pl.pigeon_pick) END AS poll,
       CASE WHEN pl.message_id IS NOT NULL THEN (SELECT json_agg(json_build_object('o', pv.option_index, 'u', pv.user_id)
          ORDER BY pv.user_id) FROM poll_votes pv WHERE pv.message_id = m.id) END AS votes,
       pc.design AS pc_design, pc.departs_at AS pc_departs_at, pc.arrives_at AS pc_arrives_at,
       pc.landed_at AS pc_landed_at, pc.souvenir AS pc_souvenir,
       m.reply_to_id, r.id AS r_id, r.user_id AS r_user_id, r.author_kind AS r_author_kind,
       COALESCE(ru.display_name, ru.username) AS r_author_name,
       r.content AS r_content, r.sticker AS r_sticker, rmd.kind AS r_media_kind, rpl.question AS r_poll_question,
       (rpc.message_id IS NOT NULL AND rpc.landed_at IS NULL) AS r_flying,
       r.deleted_at AS r_deleted_at, r.expired_at AS r_expired_at, r.expires_at AS r_expires_at,
       COALESCE(vm.visible_from_id, 0) AS visible_from,
       EXISTS (SELECT 1 FROM message_bookmarks mb WHERE mb.message_id = m.id AND mb.user_id = $1) AS bookmarked,
       (SELECT json_agg(json_build_object('emoji', rx.emoji, 'userId', rx.user_id) ORDER BY rx.created_at)
          FROM message_reactions rx WHERE rx.message_id = m.id) AS reactions
  FROM messages m
  LEFT JOIN chat_members vm ON vm.chat_id = m.chat_id AND vm.user_id = $1 AND vm.left_at IS NULL
  LEFT JOIN users au ON au.id = m.user_id
  LEFT JOIN media md ON md.id = m.media_id
  LEFT JOIN polls pl ON pl.message_id = m.id
  LEFT JOIN postcards pc ON pc.message_id = m.id
  LEFT JOIN messages r ON r.id = m.reply_to_id
  LEFT JOIN users ru ON ru.id = r.user_id
  LEFT JOIN media rmd ON rmd.id = r.media_id
  LEFT JOIN polls rpl ON rpl.message_id = r.id
  LEFT JOIN postcards rpc ON rpc.message_id = r.id
`;

const VISIBLE = `${NOT_EXPIRED} AND m.id >= COALESCE(vm.visible_from_id, 0)`;
/** A postcard still in the air must not be found by anybody but its author. */
const READABLE = `NOT (pc.message_id IS NOT NULL AND pc.landed_at IS NULL AND m.user_id IS DISTINCT FROM $1)`;

function aggregateReactions(raw: MessageRow['reactions'], viewerId: number): Reaction[] {
  const map = new Map<string, Reaction>();
  for (const item of raw ?? []) {
    const existing = map.get(item.emoji);
    if (existing) {
      existing.count += 1;
      existing.userIds?.push(item.userId);
      if (item.userId === viewerId) existing.mine = true;
    } else {
      map.set(item.emoji, { emoji: item.emoji, count: 1, mine: item.userId === viewerId, userIds: [item.userId] });
    }
  }
  return [...map.values()];
}

function mapPoll(row: MessageRow, viewerId: number): MessageV2['poll'] {
  if (!row.poll) return null;
  const votes = row.votes ?? [];
  return {
    question: row.poll.question,
    multiple: row.poll.multiple,
    closed: row.poll.closed,
    pigeonPick: row.poll.pick,
    totalVoters: new Set(votes.map((vote) => vote.u)).size,
    options: row.poll.options.map((text, index) => {
      const voterIds = votes.filter((vote) => vote.o === index).map((vote) => vote.u);
      return { text, votes: voterIds.length, mine: voterIds.includes(viewerId), voterIds };
    }),
  };
}

function hasElapsed(value: Date | null, nowMs: number): boolean {
  return value !== null && new Date(value).getTime() <= nowMs;
}

function mapReply(row: MessageRow, viewerId: number, nowMs: number): MessageV2['replyTo'] {
  if (row.r_id === null) return null;
  const gone = row.r_deleted_at !== null
    || row.r_expired_at !== null
    || hasElapsed(row.r_expires_at, nowMs)
    || row.r_id < row.visible_from; // quoted from before this viewer joined
  const hidden = gone || (row.r_flying && row.r_user_id !== viewerId);
  const mediaKind = row.r_media_kind;
  return {
    id: row.r_id,
    userId: row.r_user_id,
    content: hidden ? '' : (row.r_poll_question ?? row.r_content),
    sticker: hidden ? null : row.r_sticker,
    voice: !hidden && mediaKind === 'voice',
    deleted: gone,
    mediaKind: hidden || mediaKind === null || mediaKind === 'voice' || mediaKind === 'avatar' ? null : mediaKind,
    authorKind: row.r_author_kind,
    authorName: row.r_author_name,
  };
}

function mapMessageRow(row: MessageRow, viewerId: number, nowMs = Date.now()): MessageV2 {
  const deleted = row.deleted_at !== null;
  const removed = deleted || row.expired_at !== null || hasElapsed(row.expires_at, nowMs);
  const mine = row.user_id === viewerId;
  const flying = row.pc_design !== null && row.pc_landed_at === null;
  const hidden = removed || (flying && !mine);
  const plainText = !row.sticker && row.pc_design === null && row.poll === null && row.media?.kind !== 'voice';

  return {
    id: row.id,
    chatId: row.chat_id,
    userId: row.user_id,
    authorKind: row.author_kind,
    author: row.author ? toUserV2(row.author, viewerId) : null,
    clientId: mine ? row.client_id : null,
    content: hidden ? '' : row.content,
    sticker: removed ? null : row.sticker,
    forwarded: row.forwarded,
    linkPreview: hidden ? null : (row.link_preview ?? null),
    voice: removed || row.media?.kind !== 'voice'
      ? null
      : {
          mediaId: row.media.id,
          durationMs: row.media.duration_ms,
          mime: row.media.mime,
          url: mediaUrl(row.media.id, viewerId),
        },
    media: removed || !row.media || row.media.kind === 'voice' ? null : mediaAttachment(row.media, viewerId),
    poll: removed ? null : mapPoll(row, viewerId),
    postcard: removed || row.pc_design === null
      ? null
      : {
          design: row.pc_design,
          departsAt: toIsoRequired(row.pc_departs_at),
          arrivesAt: toIsoRequired(row.pc_arrives_at),
          landed: row.pc_landed_at !== null,
          souvenir: row.pc_landed_at !== null ? row.pc_souvenir : null,
        },
    system: row.system_event,
    mentions: hidden ? [] : row.mentions,
    replyToId: row.reply_to_id,
    replyTo: mapReply(row, viewerId, nowMs),
    reactions: removed ? [] : aggregateReactions(row.reactions, viewerId),
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
    editedAt: toIso(row.edited_at),
    deletedAt: toIso(row.deleted_at),
    expiresAt: toIso(row.expires_at),
    bookmarked: row.bookmarked,
    canEdit: !removed && mine && plainText && nowMs - new Date(row.created_at).getTime() <= MESSAGE_EDIT_WINDOW_S * 1000,
    canDelete: !removed && mine,
  };
}

export async function fetchMessageById(messageId: number, viewerId: number): Promise<MessageV2 | null> {
  const row = await one<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = $2`, [viewerId, messageId]);
  return row ? mapMessageRow(row, viewerId) : null;
}

/**
 * The same message as each of several members sees it, with three queries in total however many
 * they are. Members who joined after it was sent are left out.
 */
export async function fetchMessageForViewers(messageId: number, viewerIds: number[]): Promise<Map<number, MessageV2>> {
  const result = new Map<number, MessageV2>();
  if (viewerIds.length === 0) return result;
  const [row, bookmarks, members] = await Promise.all([
    one<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = $2`, [0, messageId]),
    query<{ user_id: number }>('SELECT user_id FROM message_bookmarks WHERE message_id = $1 AND user_id = ANY($2::int[])', [messageId, viewerIds]),
    query<{ user_id: number; visible_from_id: number }>(
      `SELECT cm.user_id, cm.visible_from_id FROM chat_members cm JOIN messages m ON m.chat_id = cm.chat_id
        WHERE m.id = $1 AND cm.user_id = ANY($2::int[]) AND cm.left_at IS NULL`,
      [messageId, viewerIds],
    ),
  ]);
  if (!row) return result;
  const bookmarked = new Set(bookmarks.map((entry) => entry.user_id));
  for (const { user_id: viewerId, visible_from_id: visibleFrom } of members) {
    if (row.id < visibleFrom) continue;
    result.set(viewerId, mapMessageRow({ ...row, bookmarked: bookmarked.has(viewerId), visible_from: visibleFrom }, viewerId));
  }
  return result;
}

export type MessagePage = { messages: MessageV2[]; hasMore: boolean };

export async function fetchLastMessages(chatId: number, viewerId: number, limit = 50): Promise<MessagePage> {
  return fetchMessagesBefore(chatId, viewerId, Number.MAX_SAFE_INTEGER, limit);
}

export async function fetchMessagesAfter(chatId: number, viewerId: number, afterId: number, limit = 200): Promise<MessagePage> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.chat_id = $2 AND m.id > $3 AND ${VISIBLE} ORDER BY m.id ASC LIMIT $4`,
    [viewerId, chatId, afterId, limit + 1],
  );
  return { messages: rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)), hasMore: rows.length > limit };
}

export async function fetchMessagesBefore(chatId: number, viewerId: number, beforeId: number, limit = 50): Promise<MessagePage> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.chat_id = $2 AND m.id < $3 AND ${VISIBLE} ORDER BY m.id DESC LIMIT $4`,
    [viewerId, chatId, beforeId, limit + 1],
  );
  return { messages: rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)).reverse(), hasMore: rows.length > limit };
}

/** Shared gallery, newest first. */
export async function fetchMediaMessages(
  chatId: number,
  viewerId: number,
  kinds: string[],
  beforeId: number,
  limit = 60,
): Promise<MessagePage> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.chat_id = $2 AND m.id < $3 AND md.kind = ANY($4::text[]) AND m.deleted_at IS NULL AND ${VISIBLE}
      ORDER BY m.id DESC LIMIT $5`,
    [viewerId, chatId, beforeId, kinds, limit + 1],
  );
  return { messages: rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)), hasMore: rows.length > limit };
}

/** Postcards that have landed, newest first. One still in the air is for nobody, not even for who wrote it. */
export async function fetchPostcards(chatId: number, viewerId: number, beforeId: number, limit = 30): Promise<MessagePage> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.chat_id = $2 AND m.id < $3 AND pc.landed_at IS NOT NULL AND m.deleted_at IS NULL AND ${VISIBLE}
      ORDER BY m.id DESC LIMIT $4`,
    [viewerId, chatId, beforeId, limit + 1],
  );
  return { messages: rows.slice(0, limit).map((r) => mapMessageRow(r, viewerId)), hasMore: rows.length > limit };
}

export async function fetchPinnedMessage(chatId: number, viewerId: number): Promise<MessageV2 | null> {
  const row = await one<MessageRow>(
    // Not a join: with this many tables Postgres would read every message of the server to find one.
    `${MESSAGE_SELECT} WHERE m.id = (SELECT message_id FROM chat_pins WHERE chat_id = $2) AND ${VISIBLE} AND m.deleted_at IS NULL`,
    [viewerId, chatId],
  );
  return row ? mapMessageRow(row, viewerId) : null;
}

const likePattern = (search: string) => `%${search.replace(/[!%_]/g, (ch) => `!${ch}`)}%`;
const matches = (param: string) =>
  `(m.content ILIKE ${param} ESCAPE '!' OR pl.question ILIKE ${param} ESCAPE '!' OR md.file_name ILIKE ${param} ESCAPE '!')`;

export async function searchMessages(chatId: number, viewerId: number, search: string): Promise<MessageV2[]> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.chat_id = $2 AND ${VISIBLE} AND ${READABLE} AND m.deleted_at IS NULL AND ${matches('$3')}
      ORDER BY m.id DESC LIMIT 50`,
    [viewerId, chatId, likePattern(search)],
  );
  return rows.map((r) => mapMessageRow(r, viewerId));
}

/** Kinds a client can show: v1 apps only know conversations with a partner. */
const kindsFor = (v2: boolean): ChatKind[] => (v2 ? ['direct', 'group'] : ['direct']);

/** Search across every conversation of the viewer (newest first). */
export async function searchAllMessages(viewerId: number, search: string, v2: boolean): Promise<MessageHitV2[]> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} JOIN chats c ON c.id = m.chat_id
      WHERE vm.user_id = $1 AND c.kind = ANY($3::text[])
        AND ${VISIBLE} AND ${READABLE} AND m.deleted_at IS NULL AND ${matches('$2')}
      ORDER BY m.id DESC LIMIT 50`,
    [viewerId, likePattern(search), kindsFor(v2)],
  );
  return messageHits(rows, viewerId);
}

export async function listBookmarks(viewerId: number, v2: boolean): Promise<MessageHitV2[]> {
  const rows = await query<MessageRow>(
    `${MESSAGE_SELECT} JOIN chats c ON c.id = m.chat_id
       JOIN message_bookmarks b ON b.message_id = m.id AND b.user_id = $1
      WHERE m.id = ANY(ARRAY(SELECT message_id FROM message_bookmarks WHERE user_id = $1))
        AND vm.user_id = $1 AND c.kind = ANY($2::text[]) AND ${VISIBLE} AND m.deleted_at IS NULL
      ORDER BY b.created_at DESC LIMIT 100`,
    [viewerId, kindsFor(v2)],
  );
  return messageHits(rows, viewerId);
}

async function messageHits(rows: MessageRow[], viewerId: number): Promise<MessageHitV2[]> {
  const chats = await query<ChatCardRow>(`${CHAT_CARD_SELECT} WHERE cm.user_id = $1 AND cm.left_at IS NULL AND c.id = ANY($2::int[])`, [
    viewerId,
    [...new Set(rows.map((row) => row.chat_id))],
  ]);
  const identities = new Map(chats.map((row) => [row.chat_id, chatIdentity(row, viewerId)]));
  return rows.flatMap((row) => {
    const identity = identities.get(row.chat_id);
    return identity ? [{ chatId: row.chat_id, message: mapMessageRow(row, viewerId), ...identity }] : [];
  });
}

// --- Who a chat is with -----------------------------------------------------

type ChatCardRow = {
  chat_id: number;
  kind: ChatKind;
  title: string | null;
  description: string;
  avatar_media_id: number | null;
  invite_code: string | null;
  role: MemberRole;
  member_count: number;
  partner: (UserCardRow & { show_last_seen: boolean }) | null;
  /** The partner may be shown as online: accepted, and nobody blocked anybody. */
  connected: boolean;
};

const CHAT_CARD_COLUMNS = `
  c.id AS chat_id, c.kind, c.title, c.description, c.avatar_media_id, c.invite_code, cm.role,
  CASE WHEN c.kind = 'group' THEN (SELECT COUNT(*)::int FROM chat_members n
    WHERE n.chat_id = c.id AND n.left_at IS NULL) ELSE 2 END AS member_count,
  CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'username', u.username,
    'avatar_emoji', u.avatar_emoji, 'avatar_color', u.avatar_color, 'display_name', u.display_name,
    'avatar_media_id', u.avatar_media_id, 'bio', u.bio, 'show_last_seen', u.show_last_seen) END AS partner,
  c.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM blocks bl WHERE c.kind = 'direct'
    AND ((bl.blocker_id = c.user_a_id AND bl.blocked_id = c.user_b_id)
      OR (bl.blocker_id = c.user_b_id AND bl.blocked_id = c.user_a_id))) AS connected`;
const CHAT_CARD_FROM = `
  FROM chat_members cm
  JOIN chats c ON c.id = cm.chat_id
  LEFT JOIN users u ON u.id = CASE WHEN c.user_a_id = cm.user_id THEN c.user_b_id ELSE c.user_a_id END`;
const CHAT_CARD_SELECT = `SELECT ${CHAT_CARD_COLUMNS} ${CHAT_CARD_FROM}`;

export function groupInfo(
  chat: Pick<ChatCardRow, 'title' | 'description' | 'avatar_media_id' | 'invite_code'>,
  role: MemberRole,
  memberCount: number,
  viewerId: number,
): GroupInfo {
  return {
    title: chat.title ?? '',
    description: chat.description,
    avatarUrl: avatarUrl(chat.avatar_media_id, viewerId),
    memberCount,
    myRole: role,
    inviteCode: role === 'member' ? null : chat.invite_code,
  };
}

function chatIdentity(row: ChatCardRow, viewerId: number) {
  if (row.kind === 'group' || !row.partner) {
    return { kind: 'group' as const, partner: null, group: groupInfo(row, row.role, row.member_count, viewerId) };
  }
  const partner: UserV2 = { ...toUserV2(row.partner, viewerId), online: row.connected && row.partner.show_last_seen && isOnline(row.partner.id) };
  return { kind: 'direct' as const, partner, group: null };
}

export function chatSettings(member: Pick<MemberRow, 'muted_until' | 'archived' | 'pinned_at' | 'marked_unread'>): ChatSettings {
  return {
    mutedUntil: hasElapsed(member.muted_until, Date.now()) ? null : toIso(member.muted_until),
    archived: member.archived,
    pinned: member.pinned_at !== null,
    markedUnread: member.marked_unread,
  };
}

export async function fetchMembers(chatId: number, viewerId: number): Promise<ChatMember[]> {
  const rows = await query<UserRow & MemberRow & { last_read_message_id: number; blocked: boolean; connected: boolean }>(
    `SELECT u.*, cm.role, cm.joined_at, cm.delivered_message_id, cm.user_id,
            EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked,
            (c.kind = 'group' OR c.status = 'accepted') AS connected,
            COALESCE(r.last_read_message_id, 0) AS last_read_message_id
       FROM chat_members cm
       JOIN chats c ON c.id = cm.chat_id
       JOIN users u ON u.id = cm.user_id
       LEFT JOIN chat_reads r ON r.chat_id = cm.chat_id AND r.user_id = cm.user_id
      WHERE cm.chat_id = $1 AND cm.left_at IS NULL
      ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, LOWER(COALESCE(u.display_name, u.username))`,
    [chatId, viewerId],
  );
  return rows.map((row) => {
    // Nothing about when a person is around, or what they opened, before they accept or once somebody blocks.
    const mine = row.user_id === viewerId;
    const known = mine || (row.connected && !row.blocked);
    const showPresence = row.show_last_seen && known;
    // Somebody who turned read receipts off is only ever shown as "delivered".
    const read = known && (row.read_receipts || mine) ? row.last_read_message_id : 0;
    return {
      user: {
        ...toUserV2(row, viewerId),
        lastSeenAt: showPresence ? toIso(row.last_seen_at) : null,
        online: showPresence && isOnline(row.user_id),
      },
      role: row.role,
      joinedAt: toIsoRequired(row.joined_at),
      readMessageId: read,
      deliveredMessageId: known ? Math.max(read, row.delivered_message_id) : 0,
    };
  });
}

// --- Chat state -------------------------------------------------------------

export async function buildChatState({ chat, member, partner }: ChatAccess, meId: number): Promise<ChatStateV2> {
  const isGroup = partner === null;
  const flags = partner ? await blockFlags(meId, partner.id) : { byMe: false, byThem: false };
  const blocked = flags.byMe || flags.byThem;
  const writtenCount = chat.status === 'pending' ? await countWrittenMessages(chat.id) : 0;
  const denied = sendDeniedReason(chat, meId, writtenCount, blocked);
  const pending = !blocked && chat.status === 'pending';
  const isRequester = chat.requested_by === meId;

  const [{ messages, hasMore }, pinned, pigeonRow, pigeonRequest, members, firstUnread] = await Promise.all([
    fetchLastMessages(chat.id, meId, 50),
    fetchPinnedMessage(chat.id, meId),
    getPigeonRow(chat.id),
    getPigeonRequest(chat.id),
    fetchMembers(chat.id, meId),
    one<{ id: number | null }>(
      `SELECT MIN(m.id) AS id FROM messages m
        WHERE m.chat_id = $1 AND m.user_id <> $2 AND m.author_kind = 'user' AND m.id >= $3
          AND m.id > COALESCE((SELECT last_read_message_id FROM chat_reads WHERE chat_id = $1 AND user_id = $2), 0)
          AND m.deleted_at IS NULL AND ${NOT_EXPIRED}`,
      [chat.id, meId, member.visible_from_id],
    ),
  ]);
  const partnerMember = partner ? members.find((entry) => entry.user.id === partner.id) : undefined;

  const identity = partner
    ? {
        kind: 'direct' as const,
        group: null,
        partner: {
          ...toUserV2(partner, meId),
          readReceipts: partner.read_receipts,
          // Presence is only shared inside an active, non-blocked conversation.
          lastSeenAt: chat.status === 'accepted' && !blocked && partner.show_last_seen ? toIso(partner.last_seen_at) : null,
          online: chat.status === 'accepted' && !blocked && partner.show_last_seen && isOnline(partner.id),
        },
      }
    : { kind: 'group' as const, partner: null, group: groupInfo(chat, member.role, members.length, meId) };

  return {
    ...identity,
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
    settings: chatSettings(member),
    members: isGroup ? members : [],
    messages,
    hasMore,
    pinned,
    partnerReadMessageId: partnerMember?.readMessageId ?? 0,
    partnerDeliveredMessageId: partnerMember?.deliveredMessageId ?? 0,
    firstUnreadId: chat.status === 'accepted' ? (firstUnread?.id ?? null) : null,
    pigeon: pigeonPayload(pigeonRow, pigeonRequest, meId),
  };
}

// --- Home -------------------------------------------------------------------

type ConversationRow = ChatCardRow & Pick<MemberRow, 'muted_until' | 'archived' | 'pinned_at' | 'marked_unread'> & {
  disappearing_seconds: number;
  created_at: Date;
  joined_at: Date;
  last_id: number | null;
  delivered_message_id: number;
  unread: number;
};

const NOT_BLOCKED = `NOT EXISTS (SELECT 1 FROM blocks b
  WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))`;
/** Counting further would only make the badge slower: apps show 999+. */
const UNREAD_CAP = 1000;

/** What everybody else has read and received, by the same rules as fetchMembers: receipts turned off count as delivered, a block as nothing. */
async function fetchReceipts(chatIds: number[], meId: number): Promise<Map<number, ChatReceipts>> {
  const rows = await query<{ chat_id: number; read: string; delivered: string }>(
    `SELECT chat_id, MIN(read) AS read, MIN(GREATEST(read, delivered)) AS delivered FROM (
       SELECT cm.chat_id,
              CASE WHEN ${NOT_BLOCKED} AND u.read_receipts THEN COALESCE(r.last_read_message_id, 0) ELSE 0 END AS read,
              CASE WHEN ${NOT_BLOCKED} THEN cm.delivered_message_id ELSE 0 END AS delivered
         FROM chat_members cm
         JOIN users u ON u.id = cm.user_id
         LEFT JOIN chat_reads r ON r.chat_id = cm.chat_id AND r.user_id = cm.user_id
        WHERE cm.chat_id = ANY($2::int[]) AND cm.user_id <> $1 AND cm.left_at IS NULL) marks
      GROUP BY chat_id`,
    [meId, chatIds],
  );
  return new Map(rows.map((row) => [row.chat_id, { readMessageId: Number(row.read), deliveredMessageId: Number(row.delivered) }]));
}

export async function buildHome(meId: number, v2: boolean, nowMs = Date.now()): Promise<HomePayloadV2> {
  const [convRows, requestRows] = await Promise.all([
    query<ConversationRow>(
      `SELECT ${CHAT_CARD_COLUMNS}, c.disappearing_seconds, c.created_at, cm.joined_at,
              cm.muted_until, cm.archived, cm.pinned_at, cm.marked_unread, cm.delivered_message_id, last.id AS last_id, unread.n AS unread
         ${CHAT_CARD_FROM}
         LEFT JOIN LATERAL (
           SELECT m.id FROM messages m
            WHERE m.chat_id = c.id AND m.id >= cm.visible_from_id AND ${NOT_EXPIRED}
            ORDER BY m.id DESC LIMIT 1) last ON TRUE
         CROSS JOIN LATERAL (
           SELECT COUNT(*)::int AS n FROM (
             SELECT 1 FROM messages m
              WHERE m.chat_id = c.id AND m.id >= cm.visible_from_id
                AND m.id > COALESCE((SELECT last_read_message_id FROM chat_reads WHERE chat_id = c.id AND user_id = $1), 0)
                AND m.author_kind <> 'system' AND m.user_id IS DISTINCT FROM $1
                AND m.deleted_at IS NULL AND ${NOT_EXPIRED}
              LIMIT ${UNREAD_CAP}) capped) unread
        WHERE cm.user_id = $1 AND cm.left_at IS NULL AND c.status = 'accepted'
          AND c.kind = ANY($2::text[]) AND ${NOT_BLOCKED}
        ORDER BY last.id DESC NULLS LAST
        LIMIT 500`,
      [meId, kindsFor(v2)],
    ),
    query<{ chat_id: number; requested_by: number; created_at: Date; partner: UserCardRow; preview: string | null }>(
      `SELECT c.id AS chat_id, c.requested_by, c.created_at, to_jsonb(u) - 'password_hash' - 'email' AS partner,
              (SELECT m.content FROM messages m
                WHERE m.chat_id = c.id AND m.deleted_at IS NULL AND ${NOT_EXPIRED}
                ORDER BY m.id ASC LIMIT 1) AS preview
         ${CHAT_CARD_FROM}
        WHERE cm.user_id = $1 AND cm.left_at IS NULL AND c.status = 'pending' AND c.kind = 'direct' AND ${NOT_BLOCKED}
        ORDER BY c.created_at DESC
        LIMIT 50`,
      [meId],
    ),
  ]);

  const chatIds = convRows.map((row) => row.chat_id);
  const [messageRows, pigeonRows, pendingRows, receipts, flightRows] = await Promise.all([
    query<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = ANY($2::bigint[])`, [meId, convRows.map((row) => row.last_id).filter(Boolean)]),
    query<PigeonRow>('SELECT * FROM pigeons WHERE chat_id = ANY($1::int[])', [chatIds]),
    query<PendingRow>(`${PENDING_SELECT} WHERE r.chat_id = ANY($1::int[])`, [chatIds]),
    v2 ? fetchReceipts(chatIds, meId) : new Map<number, ChatReceipts>(),
    v2 ? query<{ chat_id: number; until: Date }>(
      `SELECT m.chat_id, MAX(pc.arrives_at) AS until FROM postcards pc JOIN messages m ON m.id = pc.message_id
        WHERE pc.landed_at IS NULL AND m.chat_id = ANY($1::int[]) AND m.deleted_at IS NULL AND m.expired_at IS NULL GROUP BY m.chat_id`,
      [chatIds],
    ) : [],
  ]);
  const lastMessages = new Map(messageRows.map((row) => [row.chat_id, mapMessageRow(row, meId, nowMs)]));
  const pigeons = new Map(pigeonRows.map((row) => [row.chat_id, row]));
  const flights = new Map(flightRows.map((row) => [row.chat_id, row.until]));
  const pendingByChat = new Map(pendingRows.map((row) => [row.chat_id, mapPendingRow(row)]));

  const conversations = convRows.map((row): ConversationV2 => {
    const last = lastMessages.get(row.chat_id) ?? null;
    return {
      ...chatIdentity(row, meId),
      chatId: row.chat_id,
      lastMessage: last,
      unread: row.unread,
      lastActivity: last ? (last.deletedAt ? last.updatedAt : last.createdAt) : toIsoRequired(row.kind === 'group' ? row.joined_at : row.created_at),
      pigeon: pigeonPayload(pigeons.get(row.chat_id) ?? null, pendingByChat.get(row.chat_id) ?? null, meId, nowMs),
      disappearingSeconds: row.disappearing_seconds,
      settings: chatSettings(row),
      ...(v2 ? { receipts: receipts.get(row.chat_id) ?? { readMessageId: 0, deliveredMessageId: 0 }, awayUntil: toIso(flights.get(row.chat_id) ?? null), deliveredId: row.delivered_message_id } : {}),
    };
  });
  conversations.sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));

  const requests = requestRows.map((row): RequestSummary => ({
    chatId: row.chat_id,
    partner: toUserV2(row.partner, meId),
    requestedByMe: row.requested_by === meId,
    preview: row.preview,
    requestedAt: toIsoRequired(row.created_at),
  }));

  return {
    conversations,
    incoming: requests.filter((request) => !request.requestedByMe),
    outgoing: requests.filter((request) => request.requestedByMe),
    totalUnread: conversations
      .filter((conversation) => !conversation.settings.mutedUntil && !conversation.settings.archived)
      .reduce((sum, conversation) => sum + conversation.unread, 0),
  };
}

export async function searchCandidate(meId: number, username: string): Promise<SearchResult | null> {
  const row = await one<UserRow & { chat_id: number | null; chat_status: ChatStatus | null; requested_by: number | null }>(
    `SELECT u.*, c.id AS chat_id, c.status AS chat_status, c.requested_by
       FROM users u
       LEFT JOIN chats c ON c.kind = 'direct' AND c.user_a_id = LEAST(u.id, $1) AND c.user_b_id = GREATEST(u.id, $1)
      WHERE LOWER(u.username) = LOWER($2) AND u.id <> $1
      LIMIT 1`,
    [meId, username],
  );
  if (!row) return null;
  const flags = await blockFlags(meId, row.id);
  return {
    user: toUserV2(row, meId),
    chat: row.chat_id !== null && row.chat_status !== null
      ? { id: row.chat_id, status: row.chat_status, requestedByMe: row.requested_by === meId }
      : null,
    blocked: flags.byMe || flags.byThem,
  };
}
