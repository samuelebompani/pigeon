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

const SPEECH_BANK: Record<PigeonPersonality, Record<HungerBand, string[]>> = {
  grumpy: {
    content: ['coo.', 'coo... coo.', 'grr-coo.'],
    hungry: ['coo coo. coo!', 'grrr... coo coo.', 'coo?? coo.'],
    desperate: ['GRRR-COO-COO!', 'coo coo coo coo!!', 'grr... grr... coo!!'],
  },
  affectionate: {
    content: ['coo coo~', 'cu-cuuu', 'coo... coo~'],
    hungry: ['coo coo coo?', 'cu-cu-cuuu!', 'coo... coooo'],
    desperate: ['COO COO COO!!', 'cuuuuuu-coo!!', 'coo coo coo coo!!'],
  },
  chaotic: {
    content: ['COO?!', 'coo-coo-CAAW!', 'coo? coo? coo?'],
    hungry: ['COO! COO! COO!', 'ca-ca-coo-coo!', 'COOOOO?!'],
    desperate: ['COOCOOCOOCOO!!!', 'CAAW-COO-CAAW!', 'COO! COO! COOOOO!'],
  },
  lazy: {
    content: ['...coo', 'coooo...', 'cu... co...'],
    hungry: ['coo... coo...', '...coo? coo...', 'coooo... coo!'],
    desperate: ['coo... coo... coo...', 'cuuu... cooo...', '...coo!! ...coo...'],
  },
  dramatic: {
    content: ['COOOO!', 'coo... coo...', 'cu-coo!'],
    hungry: ['COO COO... COO!', 'cooooo... coo!', 'cu-coo-cooo!'],
    desperate: ['COOOOOOO!!!', 'coo... COO... COOOO!', 'CU-COO-AAAH!'],
  },
};

const FED_BANK: Record<PigeonPersonality, string[]> = {
  grumpy: ['nom... coo.', 'coo. coo.', 'gulp. grr-coo.'],
  affectionate: ['coo~ coo~', 'nom nom... cu-cuuu', 'coo~ coo~ coo~'],
  chaotic: ['NOM NOM COO!', 'coo-coo-NOM!', 'COOOOO-nom!'],
  lazy: ['nom... coo...', 'coo... nom...', '...nom...'],
  dramatic: ['NOM! COOOO!', 'coo... nom... coo!', 'nom-nom... COO!'],
};

export function speechPhrases(personality: string, band: HungerBand): string[] {
  const bank = SPEECH_BANK[personality as PigeonPersonality];
  return bank ? bank[band] : SPEECH_BANK.chaotic.content;
}

export function fedPhrases(personality: string): string[] {
  return FED_BANK[personality as PigeonPersonality] ?? FED_BANK.chaotic;
}

export function pickSpeechPhrase(personality: string, band: HungerBand, rnd: () => number = Math.random): string {
  const phrases = speechPhrases(personality, band);
  return phrases[Math.floor(rnd() * phrases.length) % phrases.length];
}

export function pickFedPhrase(personality: string, rnd: () => number = Math.random): string {
  const phrases = fedPhrases(personality);
  return phrases[Math.floor(rnd() * phrases.length) % phrases.length];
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

export function pigeonAllAccessories(): string[] {
  return Object.values(PIGEON_ACCESSORY_ZONES).flat();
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
  for (const [zone, options] of Object.entries(PIGEON_ACCESSORY_ZONES)) {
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
