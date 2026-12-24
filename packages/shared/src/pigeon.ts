import {
  FEED_AMOUNT,
  HUNGER_INTERVAL_S,
  HUNGER_STEP,
  MAX_HUNGER,
  PIGEON_ACCESSORY_ZONES,
  PIGEON_COLORS,
  PIGEON_EYE_COLORS,
  PIGEON_FOODS,
  PIGEON_LIFE_STAGES,
  PIGEON_NAMES,
  PIGEON_PERSONALITIES,
  PIGEON_START_HUNGER,
  type PigeonAnimation,
  type PigeonLifeStage,
  type PigeonPersonality,
} from './constants';
import {
  CHRISTMAS,
  ERRAND_KINDS,
  EVERYDAY_FOOD,
  LOOK_LEVELS,
  NEST_SCENERIES,
  SOUVENIRS,
  UNLOCKABLE_ACCESSORIES,
  type DiaryEntry,
  type ErrandKind,
  type GameId,
  type PostcardDesign,
  type Souvenir,
} from './v2';

// Personality makes Pip behave differently, not just talk differently:
// how often it coos, how fast it moves, what it does when idle, how it eats and flies.
export type PersonalityProfile = {
  /** Multiplier applied to the spontaneous-coo interval (lower = coos more often). */
  cooGapFactor: number;
  /** Lottie playback speed. */
  animationSpeed: number;
  /** Pool of animations cycled while Pip is just hanging out. */
  idleAnimations: PigeonAnimation[];
  /** Short sequence played when Pip is fed (ends with 'eat'). */
  feedAnimations: PigeonAnimation[];
  /** What "let Pip fly" looks like for this personality. */
  flyAnimation: PigeonAnimation;
};

export const PIGEON_PERSONALITY_PROFILES: Record<PigeonPersonality, PersonalityProfile> = {
  grumpy: {
    cooGapFactor: 1.15,
    animationSpeed: 0.9,
    idleAnimations: ['idle', 'turn', 'peck', 'idle'],
    feedAnimations: ['peck', 'eat'],
    flyAnimation: 'fly',
  },
  affectionate: {
    cooGapFactor: 0.8,
    animationSpeed: 1.0,
    idleAnimations: ['idle', 'happy', 'coo', 'hop'],
    feedAnimations: ['happy', 'eat'],
    flyAnimation: 'fly',
  },
  chaotic: {
    cooGapFactor: 0.7,
    animationSpeed: 1.2,
    idleAnimations: ['hop', 'dance', 'skate', 'turn', 'peck', 'walk'],
    feedAnimations: ['dance', 'eat'],
    flyAnimation: 'fly',
  },
  lazy: {
    cooGapFactor: 1.4,
    animationSpeed: 0.8,
    idleAnimations: ['sleep', 'idle', 'sleep', 'coo'],
    feedAnimations: ['sleep', 'eat'],
    flyAnimation: 'hop',
  },
  dramatic: {
    cooGapFactor: 1.0,
    animationSpeed: 1.05,
    idleAnimations: ['dance', 'sad', 'happy', 'coo', 'read'],
    feedAnimations: ['happy', 'eat'],
    flyAnimation: 'fly',
  },
};

export function personalityProfile(personality: string | null | undefined): PersonalityProfile {
  const key = (personality ?? '') as PigeonPersonality;
  return PIGEON_PERSONALITY_PROFILES[key] ?? PIGEON_PERSONALITY_PROFILES.chaotic;
}

// --- Age & life stages -------------------------------------------------------

export type LifeStageProfile = {
  /** Multiplier applied to the spontaneous-coo interval (lower = coos more often). */
  cooGapFactor: number;
  /** Lottie playback speed multiplier. */
  animationSpeed: number;
  /** Extra idle animations this stage likes, in front of the personality ones. */
  idleAnimations: PigeonAnimation[];
};

// Life stage changes behaviour on top of personality: chicks are bouncier and need
// attention, elders are slower, sleepier and quieter. It is a fixed trait, not derived from time.
export const PIGEON_STAGE_PROFILES: Record<PigeonLifeStage, LifeStageProfile> = {
  baby: { cooGapFactor: 0.85, animationSpeed: 1.15, idleAnimations: ['hop', 'happy', 'walk'] },
  young: { cooGapFactor: 0.95, animationSpeed: 1.05, idleAnimations: ['hop', 'walk', 'happy', 'dance'] },
  adult: { cooGapFactor: 1, animationSpeed: 1, idleAnimations: [] },
  elder: { cooGapFactor: 1.25, animationSpeed: 0.85, idleAnimations: ['sleep', 'read', 'idle', 'coo'] },
};

/** Normalises a stored life stage; unknown values fall back to adult. */
export function pigeonStage(value: unknown): PigeonLifeStage {
  return typeof value === 'string' && (PIGEON_LIFE_STAGES as readonly string[]).includes(value)
    ? (value as PigeonLifeStage)
    : 'adult';
}

export function lifeStageProfile(stage: PigeonLifeStage | null | undefined): LifeStageProfile {
  return PIGEON_STAGE_PROFILES[(stage ?? 'adult') as PigeonLifeStage] ?? PIGEON_STAGE_PROFILES.adult;
}

/** Personality and life stage combined: the profile the app actually animates. */
export function behaviourProfile(
  personality: string | null | undefined,
  stage: PigeonLifeStage | null | undefined,
): PersonalityProfile {
  const base = personalityProfile(personality);
  const life = lifeStageProfile(stage);
  const idleAnimations = [...life.idleAnimations, ...base.idleAnimations].filter(
    (animation, index, list) => list.indexOf(animation) === index,
  );
  return {
    ...base,
    cooGapFactor: base.cooGapFactor * life.cooGapFactor,
    animationSpeed: base.animationSpeed * life.animationSpeed,
    idleAnimations,
  };
}

export type PigeonStyle = {
  color: string;
  eyes: string | null;
  food: string;
  accessories: string[];
};

export type HungerBand = 'content' | 'hungry' | 'desperate';

export function currentHunger(
  hunger: number,
  hungerUpdatedAt: Date | string | null | undefined,
  nowMs: number = Date.now(),
): number {
  const base = Math.max(0, Number.isFinite(hunger) ? hunger : PIGEON_START_HUNGER);
  if (hungerUpdatedAt === null || hungerUpdatedAt === undefined || hungerUpdatedAt === '') {
    return Math.min(MAX_HUNGER, base);
  }
  const updatedMs = hungerUpdatedAt instanceof Date
    ? hungerUpdatedAt.getTime()
    : Date.parse(normalizeSqlDate(String(hungerUpdatedAt)));
  if (!Number.isFinite(updatedMs)) return Math.min(MAX_HUNGER, base);
  const elapsed = nowMs - updatedMs;
  if (elapsed <= 0) return Math.min(MAX_HUNGER, base);
  const steps = Math.floor(elapsed / (HUNGER_INTERVAL_S * 1000));
  return Math.min(MAX_HUNGER, base + steps * HUNGER_STEP);
}

// Accepts "YYYY-MM-DD HH:MM:SS" (UTC, MySQL-style) as well as ISO strings.
function normalizeSqlDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)) {
    return value.replace(' ', 'T') + 'Z';
  }
  return value;
}

export function hungerAfterFeed(current: number): number {
  return Math.max(0, current - FEED_AMOUNT);
}

export function hungerBand(hunger: number): HungerBand {
  if (hunger >= 80) return 'desperate';
  if (hunger >= 40) return 'hungry';
  return 'content';
}

export function speakGapRange(band: HungerBand): [number, number] {
  if (band === 'desperate') return [18 * 60, 25 * 60];
  if (band === 'hungry') return [35 * 60, 50 * 60];
  return [60 * 60, 80 * 60];
}

// Deterministic per (band, seed) so the rhythm does not depend on poll frequency.
// Personality and life stage scale the gap: affectionate/chaotic/chicks coo more, lazy/grumpy/elders less.
export function speakGapSeconds(
  band: HungerBand,
  seed: number,
  personality?: string | null,
  stage?: PigeonLifeStage | null,
): number {
  const [min, max] = speakGapRange(band);
  const span = max - min + 1;
  const base = min + (Math.abs(Math.trunc(seed)) % span);
  const factor = (personality ? personalityProfile(personality).cooGapFactor : 1)
    * (stage ? lifeStageProfile(stage).cooGapFactor : 1);
  return Math.max(5 * 60, Math.round(base * factor));
}

export function randomPigeonName(rnd: () => number = Math.random): string {
  return PIGEON_NAMES[Math.floor(rnd() * PIGEON_NAMES.length) % PIGEON_NAMES.length];
}

export function randomPigeonPersonality(rnd: () => number = Math.random): PigeonPersonality {
  return PIGEON_PERSONALITIES[Math.floor(rnd() * PIGEON_PERSONALITIES.length) % PIGEON_PERSONALITIES.length];
}

export function pigeonStyleDefaults(): PigeonStyle {
  return { color: 'grigio', eyes: null, food: 'panettone', accessories: [] };
}

/** Every accessory by zone: the v1 ones first. */
export function pigeonAccessoryZones(): Record<string, string[]> {
  const zones: Record<string, string[]> = {};
  for (const [zone, options] of Object.entries(PIGEON_ACCESSORY_ZONES)) zones[zone] = [...options];
  for (const [id, { zone }] of Object.entries(UNLOCKABLE_ACCESSORIES)) (zones[zone] ??= []).push(id);
  return zones;
}

export function pigeonAllAccessories(): string[] {
  return Object.values(pigeonAccessoryZones()).flat();
}

export type LookKind = 'accessories' | 'colors' | 'foods';

/** Level an accessory, a colour or a food needs (1 = free). */
export function lookLevel(kind: LookKind, id: string): number {
  return own(LOOK_LEVELS[kind], id) ?? (kind === 'accessories' ? own(UNLOCKABLE_ACCESSORIES, id)?.level : undefined) ?? 1;
}

/** Christmas in Pigeon: 1 December to 6 January, Rome time. */
export function isChristmas(nowMs: number = Date.now()): boolean {
  const day = romeDay(nowMs).slice(5);
  return day >= '12-01' || day <= '01-06';
}
export function isChristmasThing(kind: LookKind | 'sceneries', id: string): boolean {
  return kind !== 'colors' && (CHRISTMAS[kind] as readonly string[]).includes(id);
}

/** One key per thing worn: colours and foods have a prefix, because names repeat. */
export function lookKeys(style: PigeonStyle): string[] {
  return [...style.accessories, `color:${style.color}`, `food:${style.food}`];
}

/** Why something cannot be chosen now: null when it can. Things already worn stay available, except out of season. */
export function lookLock(
  kind: LookKind, id: string, level: number, kept: readonly string[] = [], nowMs: number = Date.now(),
): { level: number } | 'christmas' | null {
  if (isChristmasThing(kind, id)) return isChristmas(nowMs) ? null : 'christmas';
  const needed = lookLevel(kind, id);
  const key = kind === 'accessories' ? id : `${kind === 'colors' ? 'color' : 'food'}:${id}`;
  return needed > level && !kept.includes(key) ? { level: needed } : null;
}

/** Everything in a style that cannot be chosen now. */
export function lockedLook(style: PigeonStyle, level: number, kept: readonly string[] = [], nowMs: number = Date.now()): Array<{ level: number } | 'christmas'> {
  return [
    ...style.accessories.map((id) => lookLock('accessories', id, level, kept, nowMs)),
    lookLock('colors', style.color, level, kept, nowMs), lookLock('foods', style.food, level, kept, nowMs),
  ].filter((lock) => lock !== null);
}

/** How a saved style looks today: out of season the Christmas things are hidden, and next December they are back. */
export function seasonalStyle(style: PigeonStyle, nowMs: number = Date.now()): PigeonStyle {
  if (isChristmas(nowMs)) return style;
  return {
    ...style,
    food: isChristmasThing('foods', style.food) ? EVERYDAY_FOOD : style.food,
    accessories: style.accessories.filter((id) => !isChristmasThing('accessories', id)),
  };
}

/** What reaching exactly this level unlocks. */
export function unlocksAtLevel(level: number): { accessories: string[]; colors: string[]; foods: string[]; sceneries: string[] } {
  const at = (levels: Record<string, number>) => Object.keys(levels).filter((id) => levels[id] === level);
  return {
    accessories: [...at(LOOK_LEVELS.accessories), ...Object.keys(UNLOCKABLE_ACCESSORIES).filter((id) => UNLOCKABLE_ACCESSORIES[id].level === level)],
    colors: at(LOOK_LEVELS.colors), foods: at(LOOK_LEVELS.foods), sceneries: at(NEST_SCENERIES),
  };
}

/** Level a scenery needs now, or null when it does not exist. At Christmas the snow is for everybody. */
export function sceneryLevel(scenery: string, nowMs: number = Date.now()): number | null {
  if (isChristmasThing('sceneries', scenery) && isChristmas(nowMs)) return 1;
  return own(NEST_SCENERIES, scenery) ?? null;
}

/** The scenery to show today: snow chosen at Christmas without its level gives way to the rooftop until next December. */
export function seasonalScenery(scenery: string, level: number, nowMs: number = Date.now()): string {
  return isChristmasThing('sceneries', scenery) && (sceneryLevel(scenery, nowMs) ?? 1) > level ? 'rooftop' : scenery;
}

// Plain indexing would find inherited keys such as "constructor".
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function normalisePigeonStyle(input: Record<string, unknown> | null | undefined): PigeonStyle {
  const defaults = pigeonStyleDefaults();
  const src = input ?? {};

  let color = typeof src.color === 'string' ? src.color.trim() : defaults.color;
  if (!(PIGEON_COLORS as readonly string[]).includes(color)) color = defaults.color;

  let eyes = typeof src.eyes === 'string' ? src.eyes.trim() : '';
  if (eyes === '' || !(PIGEON_EYE_COLORS as readonly string[]).includes(eyes)) eyes = '';

  let food = typeof src.food === 'string' ? src.food.trim() : defaults.food;
  if (!(PIGEON_FOODS as readonly string[]).includes(food)) food = defaults.food;

  let requested: unknown[] = [];
  const rawAccessories = src.accessories;
  if (typeof rawAccessories === 'string') {
    requested = rawAccessories.split(',').map((s) => s.trim());
  } else if (Array.isArray(rawAccessories)) {
    requested = rawAccessories;
  }

  const accessories: string[] = [];
  for (const [zone, options] of Object.entries(pigeonAccessoryZones())) {
    const zoneKey = `accessory_${zone}`;
    let value = '';
    if (zoneKey in src) {
      value = typeof src[zoneKey] === 'string' ? (src[zoneKey] as string).trim() : '';
    } else {
      const found = requested.find((item) => typeof item === 'string' && options.includes(item));
      if (typeof found === 'string') value = found;
    }
    if (value !== '' && options.includes(value)) accessories.push(value);
  }

  return { color, eyes: eyes === '' ? null : eyes, food, accessories };
}

export function pigeonStyleFromRow(row: Record<string, unknown>): PigeonStyle {
  return normalisePigeonStyle({
    color: row.color,
    eyes: row.eyes,
    food: row.food,
    accessories: row.accessories,
  });
}

// --- Progress rules (pure, shared so the app can predict what the server will do) ---------

export const PET_COOLDOWN_S = 600;
export const PIGEON_NAME_MAX = 24;
export const XP_REWARDS = { feed: 10, pet: 5, chat: 2, errand: 25 } as const;
/** Feeding a pigeon that is not at least this hungry is fine, but earns nothing. */
export const FEED_XP_MIN_HUNGER = 20;
/** Shortest plausible time between two scores of the same game by the same person. */
export const GAME_MIN_GAP_S: Record<GameId, number> = { crumbs: 40, race: 5 };

const ROME_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
});
const ROME_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' });

/** Calendar day in Italy, as YYYY-MM-DD. */
export function romeDay(nowMs: number = Date.now()): string {
  const parts = Object.fromEntries(ROME_DAY.formatToParts(nowMs).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function romeHour(nowMs: number = Date.now()): number {
  return Number(ROME_HOUR.formatToParts(nowMs).find((p) => p.type === 'hour')?.value ?? 0);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
}

/** Monday of the week a YYYY-MM-DD day belongs to. */
export function weekStart(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}

export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const ERRAND_TARGETS: Record<ErrandKind, number> = {
  feed: 2, pet: 2, both_write: 2, send_photo: 1, send_voice: 1, play_game: 1, send_postcard: 1,
};

/** What a chat can do today; everything else is always possible with an active pigeon. */
export type ErrandAbility = { members: number; canSendPostcard: boolean };

export function errandPossible(kind: ErrandKind, ability: ErrandAbility): boolean {
  if (kind === 'both_write') return ability.members >= 2;
  if (kind === 'send_postcard') return ability.canSendPostcard;
  return true;
}

/** Same chat and day give the same errand; consecutive days walk through all the kinds. */
export function pickErrand(chatId: number, day: string, ability: ErrandAbility): ErrandKind {
  const dayNumber = Math.round(Date.parse(`${day}T00:00:00Z`) / 86400_000);
  // 3 is coprime with the 7 kinds, so a week never repeats an errand.
  const start = (hashSeed(`errand:${chatId}`) % ERRAND_KINDS.length) + dayNumber * 3;
  for (let i = 0; i < ERRAND_KINDS.length; i += 1) {
    const kind = ERRAND_KINDS[(start + i) % ERRAND_KINDS.length];
    if (errandPossible(kind, ability)) return kind;
  }
  return 'feed';
}

export function gameXp(score: number, maxScore: number): number {
  if (score <= 0) return 0;
  return 5 + Math.min(10, Math.floor((score / maxScore) * 20));
}

export function postcardXp(flightSeconds: number): number {
  if (flightSeconds >= 86400) return 30;
  if (flightSeconds >= 28800) return 20;
  if (flightSeconds >= 3600) return 15;
  return 10;
}

/** Long trips (8 h and more) look for something the nest does not have yet. */
export function drawSouvenir(owned: string[], flightSeconds: number, rnd: () => number = Math.random): Souvenir {
  const missing = SOUVENIRS.filter((kind) => !owned.includes(kind));
  const pool = flightSeconds >= 28800 && missing.length > 0 ? missing : SOUVENIRS;
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}

// --- Diary ---------------------------------------------------------------------------------

export const DIARY_MOMENTS = ['statue', 'puddle', 'crumb_heist', 'seagull', 'laundry', 'accordion', 'wifi', 'hat'] as const;
export type DiaryMoment = (typeof DIARY_MOMENTS)[number];

export type WeeklyRecap = {
  weekStart: string; pigeonName: string; personality: PigeonPersonality; variant: number;
  messages: number; xp: number; errands: number; games: number; postcards: number; souvenirs: number;
};

/** The server stores a kind plus this data, never sentences: use diaryText() to turn it into words. */
export type DiaryData = {
  adopted: { pigeonName: string; personality: PigeonPersonality };
  swapped: { pigeonName: string; previousName: string; personality: PigeonPersonality };
  renamed: { pigeonName: string; previousName: string };
  level_up: { pigeonName: string; level: number; accessories: string[]; sceneries: string[]; colors?: string[]; foods?: string[] };
  postcard: { pigeonName: string; design: PostcardDesign; flightSeconds: number; souvenir: Souvenir; senderId: number | null };
  collection: { pigeonName: string; count: number };
  errands: { pigeonName: string; count: number };
  game_record: { game: GameId; score: number; userId: number };
  days: { pigeonName: string; days: number };
  moment: { pigeonName: string; personality: PigeonPersonality; moment: DiaryMoment };
  weekly_recap: WeeklyRecap;
};
export type DiaryKind = keyof DiaryData;

type Lang = 'it' | 'en';

const SOUVENIR_NAMES: Record<Lang, Record<Souvenir, string>> = {
  it: {
    button: 'un bottone', feather: 'una piuma', ticket: 'un biglietto del tram', shell: 'una conchiglia', marble: 'una biglia',
    key: 'una chiave misteriosa', leaf: 'una foglia', coin: 'una monetina', bottle_cap: 'un tappo', ribbon: 'un nastro',
    acorn: 'una ghianda', postage_stamp: 'un francobollo',
  },
  en: {
    button: 'a button', feather: 'a feather', ticket: 'a tram ticket', shell: 'a shell', marble: 'a marble',
    key: 'a mysterious key', leaf: 'a leaf', coin: 'a small coin', bottle_cap: 'a bottle cap', ribbon: 'a ribbon',
    acorn: 'an acorn', postage_stamp: 'a postage stamp',
  },
};

export function souvenirName(kind: string, locale: Lang): string {
  return own<string>(SOUVENIR_NAMES[locale], kind) ?? kind;
}

const MOMENTS: Record<Lang, Record<DiaryMoment, string>> = {
  it: {
    statue: ':name ha litigato con una statua. Ha vinto la statua.',
    puddle: ':name ha visto un riflesso in una pozzanghera e ha salutato con educazione.',
    crumb_heist: 'Colpo grosso al bar: :name ha lasciato il locale con mezzo cornetto e nessun rimorso.',
    seagull: 'Un gabbiano ha chiesto indicazioni a :name. Ora è a Bologna.',
    laundry: ':name ha riposato su un filo del bucato. Un calzino risulta disperso.',
    accordion: ':name ha ballato a ritmo di fisarmonica. Incasso: due briciole e un applauso.',
    wifi: ':name ha scelto l\'antenna come poltrona. La puntata è finita sul più bello, ci scusiamo con il vicinato.',
    hat: ':name ha scambiato un cappello per un nido. Chi lo portava ha sorriso.',
  },
  en: {
    statue: ':name argued with a statue. The statue won.',
    puddle: ':name saw a reflection in a puddle and said a polite hello.',
    crumb_heist: 'Big job at the café: :name walked out with half a croissant and no regrets.',
    seagull: 'A seagull asked :name for directions. It is now in Bologna.',
    laundry: ':name took a nap on a washing line. One sock is missing.',
    accordion: ':name danced with an accordion player. Earnings: two crumbs and a round of applause.',
    wifi: ':name sat on the aerial. The episode stopped at the best part, sorry neighbours.',
    hat: ':name mistook a hat for a nest. The wearer was kind about it.',
  },
};

const RECAP_VOICE: Record<Lang, Record<PigeonPersonality, Array<[string, string]>>> = {
  it: {
    grumpy: [['Coo. La settimana, vista dal cornicione:', 'Un cenno del capo, uno solo. Coo.'], ['Grr… coo. Il conto della settimana, una beccata alla volta:', 'Poi si gira dall’altra parte.']],
    affectionate: [['Cu-cuuu~ I rametti della settimana, in ordine nel nido:', 'Coo~ E un’ala aperta per ogni persona.'], ['Coo coo~ I ricordi della settimana:', 'Finiscono tutti sotto l’ala.']],
    chaotic: [['COO! CAAW! La settimana, a beccate sul calendario:', 'Una pagina manca. Era buona.'], ['Coo? COO! La settimana, di corsa:', 'E via, contro una finestra.']],
    lazy: [['…coo… La settimana, vista dal cuscino:', 'Zzz… coo…'], ['Coooo… In breve:', 'Un sospiro, e la testa torna sotto l’ala.']],
    dramatic: [['COOO! Si apre il sipario sulla settimana:', 'Inchino, piuma che cade, applausi.'], ['Cu-coo! La settimana, in un atto solo:', 'Coo… COOO! Sipario.']],
  },
  en: {
    grumpy: [['Coo. The week, seen from the ledge:', 'One nod, just the one. Coo.'], ['Grr… coo. The week’s count, one peck at a time:', 'Then it turns its back.']],
    affectionate: [['Cu-cuuu~ This week’s twigs, tidy in the nest:', 'Coo~ And an open wing for everyone.'], ['Coo coo~ This week’s memories:', 'They all go under its wing.']],
    chaotic: [['COO! CAAW! The week, pecked into the calendar:', 'One page is missing. It was tasty.'], ['Coo? COO! The week, at a run:', 'And off it goes, into a window.']],
    lazy: [['…coo… The week, seen from the cushion:', 'Zzz… coo…'], ['Coooo… In short:', 'A sigh, and its head goes back under the wing.']],
    dramatic: [['COOO! The curtain rises on the week:', 'A bow, a falling feather, applause.'], ['Cu-coo! The week, in a single act:', 'Coo… COOO! Curtain.']],
  },
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function recapText(r: WeeklyRecap, locale: Lang): string {
  const it = locale === 'it';
  const facts: Array<[number, string]> = [
    [r.messages, plural(r.messages, it ? 'messaggio' : 'message', it ? 'messaggi' : 'messages')],
    [r.postcards, plural(r.postcards, it ? 'cartolina consegnata' : 'postcard delivered', it ? 'cartoline consegnate' : 'postcards delivered')],
    [r.games, plural(r.games, it ? 'partita' : 'game', it ? 'partite' : 'games')],
    [r.errands, plural(r.errands, it ? 'commissione' : 'errand', it ? 'commissioni' : 'errands')],
    [r.souvenirs, plural(r.souvenirs, 'souvenir', it ? 'souvenir' : 'souvenirs')],
    [r.xp, `${r.xp} XP`],
  ];
  const voices = RECAP_VOICE[locale][r.personality] ?? RECAP_VOICE[locale].chaotic;
  const [open, close] = voices[Math.abs(Math.trunc(r.variant)) % voices.length] ?? voices[0];
  const numbers = facts.filter(([n]) => n > 0).map(([, text]) => text).join(', ');
  return [open, numbers ? `${numbers}.` : '', close].filter(Boolean).join(' ');
}

/** Diary entry in words. Returns '' for kinds this build does not know yet, so the app can skip them. */
export function diaryText(entry: Pick<DiaryEntry, 'kind' | 'data'>, locale: string): string {
  const lang: Lang = locale === 'en' ? 'en' : 'it';
  const it = lang === 'it';
  const data = entry.data as Record<string, any>;
  const name = String(data.pigeonName ?? (it ? 'Il piccione' : 'The pigeon'));
  switch (entry.kind as DiaryKind) {
    case 'adopted':
      return it ? `${name} ora vive nel nido.` : `${name} moved into the nest.`;
    case 'swapped':
      return it ? `${data.previousName} torna in piccionaia e lascia il ramo a ${name}.` : `${data.previousName} went back to the dovecote and ${name} took over the branch.`;
    case 'renamed':
      return it ? `${data.previousName} da oggi si chiama ${name}.` : `${data.previousName} is now called ${name}.`;
    case 'level_up':
      return it ? `${name} raggiunge il livello ${data.level}!` : `${name} reached level ${data.level}!`;
    case 'postcard':
      return it ? `${name} ha consegnato una cartolina e ha trovato ${souvenirName(data.souvenir, lang)}.` : `${name} delivered a postcard and found ${souvenirName(data.souvenir, lang)}.`;
    case 'collection':
      return it ? `Collezione completa: ${data.count} souvenir diversi!` : `Collection complete: ${data.count} different souvenirs!`;
    case 'errands':
      return it ? `${plural(data.count, 'commissione portata', 'commissioni portate')} a termine insieme.` : `${plural(data.count, 'errand', 'errands')} done together.`;
    case 'game_record':
      return it ? `Nuovo record del nido: ${data.score} punti.` : `New nest record: ${data.score} points.`;
    case 'days':
      return it ? `${data.days} giorni insieme a ${name}.` : `${data.days} days with ${name}.`;
    case 'moment':
      return (own<string>(MOMENTS[lang], String(data.moment)) ?? '').replace(':name', () => name);
    case 'weekly_recap':
      return recapText(data as WeeklyRecap, lang);
    default:
      return '';
  }
}
