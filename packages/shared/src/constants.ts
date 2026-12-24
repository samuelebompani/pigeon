// Domain constants shared by the server and the app.

export const DISPLAY_NAME_MAX = 40;
export const BIO_MAX = 160;
export const GROUP_DESCRIPTION_MAX = 300;
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 100;
export const AVATAR_MAX_BYTES = 4 * 1024 * 1024;
export const THUMB_MAX_BYTES = 512 * 1024;

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

// Bump when Terms of Service / Privacy Policy change: clients re-ask acceptance.
export const LEGAL_VERSION = '2026-12-24';
/** The text inside Pigeon 1. Those apps cannot show a newer one, so they go on with this until they are updated. */
export const LEGACY_LEGAL_VERSION = '2026-12-22';

export const EMAIL_MAX_CHARS = 254;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length <= EMAIL_MAX_CHARS && EMAIL_PATTERN.test(trimmed);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}
export const PASSWORD_MIN_CHARS = 8;
export const PASSWORD_MAX_BYTES = 72;
export const MESSAGE_MAX_CHARS = 4000;
export const MESSAGE_EDIT_WINDOW_S = 900;

export const DISAPPEARING_OPTIONS = [0, 300, 3600, 86400, 604800] as const;

export const MESSAGE_STICKERS = [
  'idle', 'fly', 'peck', 'coo', 'turn', 'walk',
  'hop', 'sleep', 'happy', 'dance', 'read', 'sad', 'skate', 'eat',
] as const;
export type Sticker = (typeof MESSAGE_STICKERS)[number];

export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '👍', '🐦'] as const;

export const REPORT_REASONS = ['spam', 'harassment', 'scam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_DETAILS_MAX = 1000;

// Profile pictures are illustrated Pigeon badges (rendered from apps/mobile/assets/avatars).
export const AVATAR_IDS = ['pigeon', 'wing', 'egg', 'nest', 'leaf', 'cloud', 'moon', 'star'] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

// The API field and DB column are still called avatarEmoji / avatar_emoji for
// backwards compatibility; these were the emoji values used before the switch.
export const LEGACY_AVATAR_EMOJI: Record<string, AvatarId> = {
  '🕊️': 'pigeon',
  '🐦': 'wing',
  '🥚': 'egg',
  '🪺': 'nest',
  '🌿': 'leaf',
  '☁️': 'cloud',
  '🌙': 'moon',
  '⭐': 'star',
};

export function normalizeAvatarId(value: unknown): AvatarId {
  if (typeof value === 'string') {
    if ((AVATAR_IDS as readonly string[]).includes(value)) return value as AvatarId;
    if (LEGACY_AVATAR_EMOJI[value]) return LEGACY_AVATAR_EMOJI[value];
  }
  return 'pigeon';
}

/** Accepts both current avatar ids and legacy emoji values (for older app builds). */
export function isValidAvatar(value: unknown): boolean {
  return typeof value === 'string'
    && ((AVATAR_IDS as readonly string[]).includes(value) || value in LEGACY_AVATAR_EMOJI);
}

/** @deprecated use AVATAR_IDS */
export const AVATAR_EMOJIS = AVATAR_IDS;

export const AVATAR_COLORS = [
  'amber', 'clay', 'moss', 'sky', 'rose', 'teal', 'violet', 'slate',
] as const;

export const AVATAR_COLOR_HEX: Record<string, string> = {
  amber: '#d99a3a',
  clay: '#c06a4a',
  moss: '#5f8a5a',
  sky: '#4f91c4',
  rose: '#c96b86',
  teal: '#3d9185',
  violet: '#8570b8',
  slate: '#5b6b7c',
};

export const LOCALES = ['it', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

// --- Chat / anti-spam limits ------------------------------------------------
export const MESSAGE_MAX_PER_10S = 20;
export const MESSAGE_MAX_PER_HOUR = 1000;
export const MESSAGE_MAX_PER_DAY = 5000;
export const NEW_CONTACT_MAX_PER_DAY = 5;
export const NEW_ACCOUNT_AGE_S = 86400;
export const NEW_ACCOUNT_NEW_CONTACTS_PER_DAY = 2;
export const NEW_ACCOUNT_MESSAGES_PER_HOUR = 300;
export const PENDING_MESSAGES_MAX = 1;

// --- Pigeon -----------------------------------------------------------------
export const HUNGER_STEP = 5;
export const HUNGER_INTERVAL_S = 2400; // +5 hunger every 40 minutes
export const FEED_AMOUNT = 40;
export const MAX_HUNGER = 100;
export const PIGEON_START_HUNGER = 30;
export const PIGEON_MSG_RETENTION_DAYS = 30;
export const MESSAGES_PER_CHAT_MAX = 2000;
export const PIGEON_MSGS_PER_HOUR = 2;
export const PIGEON_MSGS_PER_DAY = 6;
export const FEED_MSG_MIN_GAP_S = 300;

export const PIGEON_NAMES = [
  'Archimede', 'Biscotto', 'Cleo', 'Dottie', 'Ernesto',
  'Frittella', 'Gnocchi', 'Orazio', 'Iggy', 'Ginepro',
  'Lenticchia', 'Mortimer', 'Noodle', 'Pretzel', 'Rabarbaro',
  'Vesper', 'Waffle', 'Serse', 'Yolanda', 'Zeppola',
  'Babà', 'Bignè', 'Brioche', 'Brownie', 'Cannolo',
  'Cheesecake', 'Churro', 'Ciambella', 'Croissant', 'Cupcake',
  'Éclair', 'Gelato', 'Macaron', 'Maritozzo', 'Meringa',
  'Muffin', 'Panettone', 'Panna Cotta', 'Profiterole', 'Sfogliatella',
  'Sorbetto', 'Strudel', 'Tiramisù', 'Torta', 'Zabaione',
] as const;

export const PIGEON_PERSONALITIES = [
  'grumpy', 'affectionate', 'chaotic', 'lazy', 'dramatic',
] as const;
export type PigeonPersonality = (typeof PIGEON_PERSONALITIES)[number];

// --- Life stage (fixed trait: pigeons do not age over time) ------------------
export const PIGEON_LIFE_STAGES = ['baby', 'young', 'adult', 'elder'] as const;
export type PigeonLifeStage = (typeof PIGEON_LIFE_STAGES)[number];

/** How many adoptable pigeons the shared dovecote tries to keep available. */
export const DOVECOTE_SIZE = 6;
/** A pending adoption/swap older than this is dropped, returning the pigeon to the pool. */
export const PIGEON_REQUEST_TTL_DAYS = 7;

export const PIGEON_COLORS = [
  'grigio', 'bianco', 'nero', 'marrone', 'crema', 'rosa', 'azzurro', 'menta', 'lilla',
] as const;

export const PIGEON_EYE_COLORS = [
  'arancio', 'giallo', 'verde', 'azzurro', 'blu', 'viola', 'rosa', 'rosso', 'nocciola',
] as const;

export const PIGEON_FOODS = [
  'panettone', 'pandoro', 'pane', 'pizza', 'cornetto', 'biscotto', 'mais', 'semi',
] as const;

export const PIGEON_ACCESSORY_ZONES: Record<string, readonly string[]> = {
  head: ['santa_hat', 'baseball_cap', 'beanie', 'crown', 'flower', 'headphones'],
  face: ['glasses', 'sunglasses'],
  neck: ['scarf', 'bow_tie', 'tie', 'pearls'],
  feet: ['shoes', 'skates', 'heels'],
  bag: ['mail_bag', 'purse', 'tote'],
};

export const PIGEON_ANIMATIONS = MESSAGE_STICKERS;
export type PigeonAnimation = Sticker;
