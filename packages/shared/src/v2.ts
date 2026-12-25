// Pigeon 2 contract shared by server and app. Additive to types.ts: v1 fields keep their meaning.
import type {
  ChatState, ConversationSummary, DovecotePigeon, HomePayload, Me, Message, PigeonState, PublicUser, ReplyPreview,
} from './types';

export const CLIENT_HEADER = 'X-Pigeon-Client';
export const CLIENT_VERSION = 2;

export const GROUP_MAX_MEMBERS = 64;
export const GROUP_TITLE_MAX = 60;
export const POLL_MAX_OPTIONS = 10;
export const IMAGE_MAX_BYTES = 12 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 64 * 1024 * 1024;
export const FILE_MAX_BYTES = 32 * 1024 * 1024;

export type ChatKind = 'direct' | 'group' | 'secret';
export type MemberRole = 'owner' | 'admin' | 'member';
export type ThemePreference = 'system' | 'light' | 'dark';
export type DeliveryState = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

/** Added to PublicUser. Show displayName, falling back to username. */
export type UserExtras = { displayName: string | null; avatarUrl: string | null; bio?: string; online?: boolean };
export type UserV2 = PublicUser & UserExtras;

export type ChatMember = { user: UserV2; role: MemberRole; joinedAt: string; readMessageId: number; deliveredMessageId: number };

export type ChatSettings = {
  mutedUntil: string | null; archived: boolean; pinned: boolean;
  /** Set by hand, to come back to it. Only this person knows. Missing on older servers. */
  markedUnread?: boolean;
};

/** `partner` stays set for direct and secret chats; groups use `group`. */
export type GroupInfo = {
  title: string; description: string; avatarUrl: string | null; memberCount: number;
  myRole: MemberRole; inviteCode: string | null; // inviteCode only for owner/admin
};

export type MediaKind = 'image' | 'video' | 'file';
export type MediaAttachment = {
  mediaId: number; kind: MediaKind; mime: string; sizeBytes: number; url: string; thumbUrl: string | null;
  width: number | null; height: number | null; durationMs: number; fileName: string | null;
};

export type Poll = {
  question: string; multiple: boolean; closed: boolean; totalVoters: number;
  /** The answer the pigeon pecked. It is not a vote. Missing on older servers. */
  pigeonPick?: number | null;
  options: Array<{ text: string; votes: number; mine: boolean; voterIds: number[] }>;
};

export type SystemEvent =
  | { kind: 'group_created' | 'left'; actorId: number; actorName: string }
  | { kind: 'member_joined' | 'member_added' | 'member_removed'; actorId: number; actorName: string; targetName: string }
  | { kind: 'title_changed'; actorId: number; actorName: string; title: string }
  | { kind: 'pigeon_adopted'; pigeonName: string }
  | { kind: 'pigeon_level'; pigeonName: string; level: number };

// --- Postcards ---------------------------------------------------------------
export const POSTCARD_DESIGNS = ['skyline', 'sea', 'mountains', 'piazza', 'night', 'love'] as const;
export type PostcardDesign = (typeof POSTCARD_DESIGNS)[number];
export const POSTCARD_FLIGHTS_S = [600, 3600, 28800, 86400] as const;
export const SOUVENIRS = [
  'button', 'feather', 'ticket', 'shell', 'marble', 'key', 'leaf', 'coin', 'bottle_cap', 'ribbon', 'acorn', 'postage_stamp',
] as const;
export type Souvenir = (typeof SOUVENIRS)[number];
/** Until landing, message.content is '' for everybody except the author. */
export type Postcard = { design: PostcardDesign; departsAt: string; arrivesAt: string; landed: boolean; souvenir: Souvenir | null };

/** Extra Message fields. v1 clients ignore them. */
export type MessageExtras = {
  authorKind: 'user' | 'pigeon' | 'system';
  /** Author snapshot for groups; null for pigeon and system messages. */
  author: UserV2 | null;
  clientId: string | null;
  media: MediaAttachment | null;
  poll: Poll | null;
  postcard: Postcard | null;
  system: SystemEvent | null;
  mentions: number[];
};
export type MessageV2 = Omit<Message, 'replyTo'> & MessageExtras & { replyTo: ReplyPreviewV2 | null };

// --- Pigeon progress -----------------------------------------------------------
export const XP_DAILY_CAPS = { feed: 30, pet: 15, chat: 40, game: 30, postcard: 30, errand: 25 } as const;
export type XpSource = keyof typeof XP_DAILY_CAPS;
export const PIGEON_MAX_LEVEL = 30;

/** Total XP needed to reach a level (level 1 = 0). */
export function xpForLevel(level: number): number {
  const n = Math.max(1, Math.min(PIGEON_MAX_LEVEL, Math.trunc(level))) - 1;
  return 40 * n + 10 * n * n;
}
export function levelForXp(xp: number): number {
  let level = 1;
  while (level < PIGEON_MAX_LEVEL && xp >= xpForLevel(level + 1)) level += 1;
  return level;
}

export const ERRAND_KINDS = ['feed', 'pet', 'both_write', 'send_photo', 'send_voice', 'play_game', 'send_postcard'] as const;
export type ErrandKind = (typeof ERRAND_KINDS)[number];
export type Errand = { kind: ErrandKind; target: number; progress: number; completed: boolean };

export const NEST_SCENERIES: Record<string, number> = {
  rooftop: 1, balcony: 3, piazza: 6, park: 9, seaside: 12, snow: 16, night_city: 20, space: 25,
};
/** What the wardrobe asks a level for, besides the accessories below. Anything missing here is free. */
export const LOOK_LEVELS = {
  accessories: {
    flower: 3, bow_tie: 4, sunglasses: 6, tote: 8, tie: 11, skates: 14, headphones: 15, purse: 16, pearls: 18, heels: 22, crown: 30,
  } as Record<string, number>,
  colors: { rosa: 4, menta: 9, azzurro: 12, lilla: 21 } as Record<string, number>,
  foods: { cornetto: 5, pizza: 8 } as Record<string, number>,
};
/** Christmas things: for every pigeon, at any level, from 1 December to 6 January. Then they go back in the box. */
export const CHRISTMAS = { accessories: ['santa_hat'], foods: ['panettone', 'pandoro'], sceneries: ['snow'] } as const;
/** What a pigeon eats when its Christmas food is back in the box. */
export const EVERYDAY_FOOD = 'mais';

/** New accessories of version 2, earned by level. */
export const UNLOCKABLE_ACCESSORIES: Record<string, { zone: string; level: number }> = {
  party_hat: { zone: 'head', level: 2 }, chef_hat: { zone: 'head', level: 5 }, monocle: { zone: 'face', level: 7 },
  medal: { zone: 'neck', level: 10 }, pilot_goggles: { zone: 'face', level: 13 }, wizard_hat: { zone: 'head', level: 17 },
  rain_boots: { zone: 'feet', level: 19 }, astronaut_helmet: { zone: 'head', level: 25 },
};

export type GameId = 'crumbs' | 'race';
export const GAME_MAX_SCORE: Record<GameId, number> = { crumbs: 400, race: 2000 };
export type LeaderboardEntry = { user: UserV2; score: number };
export type DiaryEntry = { id: number; kind: string; data: Record<string, unknown>; createdAt: string };

/** xp, levelXp and nextLevelXp are running totals: bar = (xp - levelXp) / (nextLevelXp - levelXp). nextLevelXp is null at the top level. */
export type PigeonProgress = {
  xp: number; level: number; levelXp: number; nextLevelXp: number | null; scenery: string; canPet: boolean;
  /** Out with somebody's postcard: when it lands (never whose, or what it says). Null when it is in the nest. */
  awayUntil: string | null;
  /** Things it has already worn: they stay available, whatever their level. Keys from lookKeys(). */
  kept: string[];
  errand: Errand | null; souvenirs: Array<{ kind: Souvenir; count: number }>;
  leaderboard: Record<GameId, LeaderboardEntry[]>;
};
export type NestPayload = { pigeon: PigeonState | null; progress: PigeonProgress | null; candidates?: DovecotePigeon[] };

// --- Secret chats ----------------------------------------------------------------
export type SecretChatInfo = {
  chatId: number; partner: UserV2; status: 'pending' | 'accepted' | 'closed'; requestedByMe: boolean;
  requesterKey: string; accepterKey: string | null; thisDevice: boolean; createdAt: string;
};
export type SecretEnvelope = {
  id: number; chatId: number; senderId: number; counter: number; nonce: string; ciphertext: string; createdAt: string;
};

export type ServerEventV2 =
  | { type: 'chat:delivered'; chatId: number; userId: number; deliveredMessageId: number }
  | { type: 'chat:members'; chatId: number }
  | { type: 'chat:removed'; chatId: number }
  | { type: 'chat:settings'; chatId: number; settings: ChatSettings }
  | { type: 'presence'; userId: number; online: boolean; lastSeenAt: string | null }
  | { type: 'postcard:landed'; chatId: number; message: MessageV2 }
  | { type: 'pigeon:progress'; chatId: number; progress: PigeonProgress; leveledUp: boolean }
  | { type: 'pigeon:petted'; chatId: number; userId: number }
  | { type: 'secret:updated'; chat: SecretChatInfo }
  | { type: 'secret:envelope'; envelope: SecretEnvelope };

// --- REST additions (all under /api) ------------------------------------------------
// POST   /chats/group {title, usernames[]}                 -> {chatId}   only people you already chat with
// PATCH  /chats/:id/group {title?, description?, avatarMediaId?}   admin
// GET    /chats/:id/members                                -> {members: ChatMember[]}
// POST   /chats/:id/members {usernames[]}                  admin
// PATCH  /chats/:id/members/:userId {role}                 owner
// DELETE /chats/:id/members/:userId                        admin, or yourself to leave
// POST   /chats/:id/invite/reset -> {inviteCode} ; GET /invites/:code ; POST /invites/:code/join -> {chatId}
// PATCH  /chats/:id/settings {mutedUntil?, archived?, pinned?}
// POST   /chats/:id/delivered {lastMessageId}
// POST   /media?kind=image|video|file|avatar  multipart: file, thumb?, width?, height?, durationMs?  -> {media}
// GET    /media/:id (+ ?thumb=1), signed, Range supported, streamed from disk
// POST   /chats/:id/messages also accepts clientId, mediaId, mentions[], poll{question,options[],multiple}, postcard{design,flightSeconds}
// POST   /messages/:id/vote {options:number[]} ; POST /messages/:id/poll/close
// GET    /chats/:id/media?kind=&before=                     shared gallery
// GET    /chats/:id/nest -> NestPayload ; GET /chats/:id/diary?before= -> {entries, hasMore}
// POST   /chats/:id/pigeon actions add: pet, scenery{scenery}, rename{name}
// POST   /chats/:id/games/:game/score {score}               -> {progress}
// GET    /push/web/key -> {publicKey} ; POST|DELETE /push/web/subscription
// GET    /secret -> {chats} ; POST /secret {username, publicKey} ; POST /secret/:id/accept {publicKey} ; DELETE /secret/:id
// GET    /secret/:id/envelopes?after= ; POST /secret/:id/envelopes {counter, nonce, ciphertext} ; POST /secret/:id/ack {upToId}

// --- Payload shapes (v2 clients) -------------------------------------------------------
// WebSocket: browsers cannot set headers on /ws, so connect with /ws?token=...&client=2.
export type MeV2 = Me & UserExtras & { bio: string; theme: ThemePreference };
/** PATCH /me additions; null clears a value. */
export type MePatchV2 = { displayName?: string | null; bio?: string; theme?: ThemePreference; avatarMediaId?: number | null };

type ChatIdentity =
  | { kind: 'direct'; partner: UserV2; group: null }
  | { kind: 'group'; partner: null; group: GroupInfo };

export type ReplyPreviewV2 = ReplyPreview & {
  mediaKind: MediaKind | null; authorKind: 'user' | 'pigeon' | 'system'; authorName: string | null;
};
export type ConversationV2 = Omit<ConversationSummary, 'partner' | 'lastMessage'> & ChatIdentity
  & {
    settings: ChatSettings; lastMessage: MessageV2 | null;
    /** Up to which message everybody else has read and received: the ticks in the list. v2 only, missing on older servers. */
    receipts?: ChatReceipts;
    /** The pigeon is out with somebody's postcard. v2 only, missing on older servers. */
    awayUntil?: string | null;
    /** Newest message this person's devices already confirmed; missing on older servers. */
    deliveredId?: number;
  };
export type ChatReceipts = { readMessageId: number; deliveredMessageId: number };
/** totalUnread skips muted and archived chats. */
export type HomePayloadV2 = Omit<HomePayload, 'conversations'> & { conversations: ConversationV2[] };
export type ChatStateV2 = Omit<ChatState, 'partner' | 'messages' | 'pinned'> & {
  settings: ChatSettings; members: ChatMember[]; partnerDeliveredMessageId: number;
  messages: MessageV2[]; pinned: MessageV2 | null;
} & (
  | { kind: 'direct'; partner: UserV2 & { readReceipts: boolean }; group: null }
  | { kind: 'group'; partner: null; group: GroupInfo }
);
/** Bookmarks and message search. */
export type MessageHitV2 = { chatId: number; message: MessageV2 } & ChatIdentity;
export type InvitePreview = {
  title: string; description: string; avatarUrl: string | null; memberCount: number; alreadyMember: boolean; chatId: number | null;
};
export type WebPushPayload = { title: string; body: string; tag: string; data: { chatId: number } };

/** Admin page: the state of the machine. Numbers only, never who. */
export type ServerLevel = 'ok' | 'warn' | 'bad';
export type ServerProblem = { code: 'disk' | 'memory' | 'app' | 'cpu' | 'database' | 'slow' | 'errors' | 'logins'; level: 'warn' | 'bad' };
export type ServerHistorySlot = { at: string; cpu: number; memory: number; online: number; requests: number; errors: number; failedLogins: number };
export type AdminServer = {
  generatedAt: string; level: ServerLevel; problems: ServerProblem[];
  machine: { cpuPercent: number; cores: number; memoryUsed: number; memoryTotal: number; diskFree: number; diskTotal: number; uptimeS: number };
  /** `memoryLimit` is null without a container limit. */
  app: { memory: number; memoryLimit: number | null; uptimeS: number; responseMs: number; longestPauseMs: number };
  database: { bytes: number; connections: number; answerMs: number };
  access: {
    online: number; devices24h: number; devices7d: number; logins24h: number; failedLogins24h: number;
    signups24h: number; requests24h: number; errors24h: number;
  };
  /** Half hours of the last day, oldest first. Null where the server was off. */
  history: Array<ServerHistorySlot | null>;
};
