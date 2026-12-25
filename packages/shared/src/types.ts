import type { PigeonStyle } from './pigeon';
import type { Locale, PigeonLifeStage, PigeonPersonality, ReportReason } from './constants';

export type PublicUser = {
  id: number;
  username: string;
  avatarEmoji: string;
  avatarColor: string;
  /** Only present (non-null) when the user opted in to sharing it. */
  lastSeenAt?: string | null;
};

export type Me = PublicUser & {
  email: string | null;
  notifyMessages: boolean;
  notifyPigeon: boolean;
  readReceipts: boolean;
  showLastSeen: boolean;
  locale: Locale;
  isAdmin: boolean;
  createdAt: string;
  termsVersion: string | null;
  termsAcceptedAt: string | null;
  /** True when the stored acceptance is missing or older than the server's current version. */
  needsTermsAcceptance: boolean;
};

/** A logged-in device / refresh-token session. */
export type SessionInfo = {
  id: number;
  userAgent: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
};

export type SessionPayload = {
  user: Me;
  accessToken: string;
  refreshToken: string;
};

export type RegisterPayload = SessionPayload & {
  recoveryCodes: string[];
};

export type RecoveryCodesStatus = {
  total: number;
  remaining: number;
  createdAt: string | null;
};

export type RecoveryCodesPayload = RecoveryCodesStatus & {
  codes: string[];
};

export type ChatStatus = 'pending' | 'accepted' | 'declined';

export type Reaction = {
  emoji: string;
  count: number;
  mine: boolean;
  /** Who, in the order they reacted. Missing on older servers. */
  userIds?: number[];
};

export type ReplyPreview = {
  id: number;
  userId: number | null;
  content: string;
  sticker: string | null;
  /** True when the quoted message is a voice note. */
  voice: boolean;
  deleted: boolean;
};

/** A playable voice note attached to a message (URL is signed per viewer). */
export type VoiceNote = {
  mediaId: number;
  durationMs: number;
  mime: string;
  url: string;
};

/** OpenGraph/Twitter card metadata fetched server-side for the first URL in a message. */
export type LinkPreview = {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
};

export type Message = {
  id: number;
  chatId: number;
  userId: number | null; // null = Pip the pigeon
  content: string;
  sticker: string | null;
  /** Set when the message was forwarded from another conversation. */
  forwarded: boolean;
  /** OpenGraph card for the first link in the text, if any. */
  linkPreview: LinkPreview | null;
  /** Voice note attached to the message, if any. */
  voice: VoiceNote | null;
  replyToId: number | null;
  replyTo: ReplyPreview | null;
  reactions: Reaction[];
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  expiresAt: string | null;
  bookmarked: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

/** A pigeon waiting in the shared dovecote, ready to be adopted. */
export type DovecotePigeon = {
  id: number;
  name: string;
  personality: PigeonPersonality;
  style: PigeonStyle;
  /** Fixed life stage: pigeons never age over time. */
  stage: PigeonLifeStage;
  origin: 'wild' | 'returned';
};

/** An adoption (or swap) waiting for the partner's answer. */
export type PendingPigeonRequest = {
  requestedByMe: boolean;
  candidate: DovecotePigeon;
  /** True when the chat already has a pigeon that would go back to the dovecote. */
  replacesActive: boolean;
};

export type PigeonState = {
  status: 'pending' | 'active';
  requestedByMe: boolean;
  name: string | null;
  personality: PigeonPersonality | null;
  hunger: number;
  style: PigeonStyle;
  /** Fixed life stage (chick/young/adult/elder); it does not change over time. */
  stage: PigeonLifeStage;
  /** Present while an adoption/swap request is waiting for an answer. */
  pending: PendingPigeonRequest | null;
};

export type ConversationSummary = {
  chatId: number;
  partner: PublicUser;
  lastMessage: Message | null;
  unread: number;
  lastActivity: string;
  pigeon: PigeonState | null;
  disappearingSeconds: number;
};

export type RequestSummary = {
  chatId: number;
  partner: PublicUser;
  requestedByMe: boolean;
  preview: string | null;
  requestedAt: string;
};

export type HomePayload = {
  conversations: ConversationSummary[];
  incoming: RequestSummary[];
  outgoing: RequestSummary[];
  totalUnread: number;
};

export type ChatState = {
  chatId: number;
  status: ChatStatus | 'blocked';
  rawStatus: ChatStatus;
  requestedByMe: boolean;
  canSend: boolean;
  sendBlockReason: string | null;
  canAccept: boolean;
  canDecline: boolean;
  canCancel: boolean;
  blockedByMe: boolean;
  blockedByThem: boolean;
  disappearingSeconds: number;
  partner: PublicUser & { readReceipts: boolean };
  messages: Message[];
  hasMore: boolean;
  pinned: Message | null;
  partnerReadMessageId: number;
  firstUnreadId: number | null;
  pigeon: PigeonState | null;
};

export type SearchResult = {
  user: PublicUser;
  chat: { id: number; status: ChatStatus; requestedByMe: boolean } | null;
  blocked: boolean;
};

export type BookmarkItem = {
  chatId: number;
  partner: PublicUser;
  message: Message;
};

/** A message matching a global search, with its conversation context. */
export type MessageSearchItem = BookmarkItem;

export type PigeonAction =
  | 'request' | 'accept' | 'decline' | 'cancel' | 'feed' | 'style';

// --- WebSocket protocol -------------------------------------------------------

/** Who sent a message, so in-app notifications can show a name and avatar without extra requests. */
export type MessageSender = {
  name: string;
  isPigeon: boolean;
  avatarEmoji: string;
  avatarColor: string;
};

// Events are delivered per-recipient already personalised (mine flags, bookmarks, etc.).
export type ServerEvent =
  | { type: 'hello'; userId: number; now?: number }
  | { type: 'message:new'; chatId: number; message: Message; sender?: MessageSender }
  | { type: 'message:updated'; chatId: number; message: Message }
  | { type: 'message:removed'; chatId: number; messageId: number }
  | { type: 'typing'; chatId: number; userId: number; typing: boolean }
  | { type: 'chat:read'; chatId: number; userId: number; lastReadMessageId: number }
  | { type: 'chat:updated'; chatId: number }
  | { type: 'chat:pinned'; chatId: number; pinned: Message | null }
  | { type: 'chat:disappearing'; chatId: number; seconds: number }
  | { type: 'pigeon:updated'; chatId: number; pigeon: PigeonState | null }
  | { type: 'pong' };

export type ClientEvent =
  | { type: 'ping' }
  | { type: 'focus'; chatId: number | null };

export type ApiErrorBody = {
  error: { code: string; message: string };
};

// --- Admin dashboard (aggregated, anonymised counts only) ---------------------

export type AdminCount = { key: string; count: number };

export type AdminTrendPoint = {
  date: string; // YYYY-MM-DD
  total: number;
  human: number;
  pigeon: number;
};

export type AdminStats = {
  generatedAt: string;
  users: {
    total: number;
    new24h: number;
    new7d: number;
    new30d: number;
    receiptsOff: number;
  };
  activeUsers: { d7: number; d30: number };
  chats: {
    total: number;
    accepted: number;
    pending: number;
    declined: number;
    active7d: number;
    active30d: number;
    acceptanceRate: number;
    avgMessages: number;
  };
  messages: {
    total: number;
    human: number;
    pigeon: number;
    stickers: number;
    replies: number;
    edited: number;
    ephemeral: number;
    last24h: number;
    last7d: number;
    last30d: number;
    removed: number;
    avgLength: number;
  };
  pigeons: {
    /** Every pigeon ever registered in the shared dovecote (including unadopted ones). */
    total: number;
    active: number;
    /** Current lifecycle state in the permanent registry. */
    adopted: number;
    dovecote: number;
    reserved: number;
    returned: number;
    adoptions: number;
    pending: number;
    adoptionRate: number;
    new7d: number;
    new30d: number;
    avgAgeDays: number;
    withoutPigeon: number;
    names: string[];
    stages: AdminCount[];
    hunger: {
      total: number;
      avgHunger: number;
      minHunger: number;
      maxHunger: number;
      bands: { key: 'content' | 'hungry' | 'desperate'; count: number }[];
      histogram: AdminCount[];
    };
    colors: AdminCount[];
    eyes: AdminCount[];
    foods: AdminCount[];
    accessories: {
      withAccessories: number;
      coverageRate: number;
      avgPerPigeon: number;
      popular: AdminCount[];
    };
    activity: {
      spoke24h: number;
      spoke7d: number;
      neverSpoke: number;
      messages: number;
      avgMessagesPerPigeon: number;
    };
  };
  interactions: { reactions: number; pins: number; bookmarks: number };
  safety: {
    blocks: number;
    reportsTotal: number;
    reportsOpen: number;
    reportsReviewed: number;
    reportsDismissed: number;
  };
  personalities: AdminCount[];
  stickers: AdminCount[];
  reportReasons: AdminCount[];
  trends: {
    messages: AdminTrendPoint[];
    users: { date: string; count: number }[];
    pigeons: { date: string; count: number }[];
  };
};

export type { PigeonStyle, Locale, PigeonPersonality, ReportReason };
