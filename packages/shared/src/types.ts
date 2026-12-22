import type { PigeonStyle } from './pigeon';
import type { Locale, PigeonPersonality, ReportReason } from './constants';

export type PublicUser = {
  id: number;
  username: string;
  avatarEmoji: string;
  avatarColor: string;
};

export type Me = PublicUser & {
  notifyMessages: boolean;
  notifyPigeon: boolean;
  readReceipts: boolean;
  locale: Locale;
  isAdmin: boolean;
  createdAt: string;
};

export type SessionPayload = {
  user: Me;
  accessToken: string;
  refreshToken: string;
};

export type ChatStatus = 'pending' | 'accepted' | 'declined';

export type Reaction = {
  emoji: string;
  count: number;
  mine: boolean;
};

export type ReplyPreview = {
  id: number;
  userId: number | null;
  content: string;
  sticker: string | null;
  deleted: boolean;
};

export type Message = {
  id: number;
  chatId: number;
  userId: number | null; // null = Pip the pigeon
  content: string;
  sticker: string | null;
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

export type PigeonState = {
  status: 'pending' | 'active';
  requestedByMe: boolean;
  name: string | null;
  personality: PigeonPersonality | null;
  hunger: number;
  style: PigeonStyle;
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

export type PigeonAction =
  | 'request' | 'accept' | 'decline' | 'cancel' | 'feed' | 'style';

// --- WebSocket protocol -------------------------------------------------------

// Events are delivered per-recipient already personalised (mine flags, bookmarks, etc.).
export type ServerEvent =
  | { type: 'hello'; userId: number }
  | { type: 'message:new'; chatId: number; message: Message }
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
    total: number;
    active: number;
    pending: number;
    adoptionRate: number;
    new7d: number;
    new30d: number;
    avgAgeDays: number;
    withoutPigeon: number;
    names: string[];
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
