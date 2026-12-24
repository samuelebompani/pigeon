// What the pigeon does on its own. Pure: the scene asks "what now?" and draws the answer.
import { behaviourProfile, type HungerBand, type PigeonAnimation, type PigeonLifeStage } from '@pigeon/shared';

export type DayPart = 'dawn' | 'day' | 'dusk' | 'night';

export function dayPart(hour: number): DayPart {
  if (hour >= 6 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 18) return 'day';
  if (hour >= 18 && hour < 21) return 'dusk';
  return 'night';
}

export type Moment = { animation: PigeonAnimation; ms: number; walkTo: number | null };
export type Mood = {
  personality: string | null | undefined; stage: PigeonLifeStage | null | undefined; band: HungerBand; part: DayPart;
};

const WALK_CHANCE: Record<string, number> = { chaotic: 0.42, affectionate: 0.32, dramatic: 0.3, grumpy: 0.24, lazy: 0.12 };

/** The things it likes, with the hour and the appetite mixed in. Never a sad pigeon: an empty tummy only makes it peck. */
export function idlePool({ personality, stage, band, part }: Mood): PigeonAnimation[] {
  const pool = behaviourProfile(personality, stage).idleAnimations.filter((a) => a !== 'sad' && a !== 'walk' && a !== 'eat');
  if (band !== 'content') pool.push('peck', 'peck');
  if (part === 'night') pool.push('sleep', 'sleep', 'sleep');
  if (pool.length === 0) pool.push('idle');
  return pool;
}

const LENGTH: Partial<Record<PigeonAnimation, [number, number]>> = {
  sleep: [9000, 15000], read: [8000, 12000], idle: [4500, 8000], dance: [3800, 6000], skate: [3600, 5400], hop: [2400, 3600],
};

/** The next thing to do. `walkTo` is a share of the free ground, from 0 (left) to 1 (right). */
export function nextMoment(mood: Mood, previous: PigeonAnimation | null, random: () => number = Math.random): Moment {
  const chance = (WALK_CHANCE[mood.personality ?? ''] ?? 0.28) * (mood.part === 'night' ? 0.4 : 1) * (mood.stage === 'elder' ? 0.6 : 1);
  if (previous !== 'walk' && random() < chance) return { animation: 'walk', ms: 0, walkTo: random() };
  const pool = idlePool(mood);
  const fresh = pool.filter((a) => a !== previous);
  const from = fresh.length > 0 ? fresh : pool;
  const animation = from[Math.floor(random() * from.length) % from.length];
  const [min, max] = LENGTH[animation] ?? [3000, 5200];
  return { animation, ms: Math.round(min + random() * (max - min)), walkTo: null };
}

/**
 * Counts strokes. A cuddle is one long stroke or three taps; small steps give a heart each, so every touch answers.
 */
export class PetMeter {
  private travelled = 0;
  private sinceHeart = 0;
  private taps = 0;
  private lastTap = 0;

  /** The finger moved by this many points. */
  stroke(distance: number): { heart: boolean; cuddle: boolean } {
    const before = this.travelled;
    this.travelled += Math.abs(distance);
    this.sinceHeart += Math.abs(distance);
    const heart = this.sinceHeart >= 34;
    if (heart) this.sinceHeart = 0;
    return { heart, cuddle: before < 130 && this.travelled >= 130 };
  }

  tap(now: number): { cuddle: boolean } {
    this.taps = now - this.lastTap < 1500 ? this.taps + 1 : 1;
    this.lastTap = now;
    return { cuddle: this.taps === 3 };
  }

  /** The finger left the pigeon. */
  end(): void {
    this.travelled = 0;
    this.sinceHeart = 0;
  }
}

/** Share of the way to the next level, from 0 to 1. */
export function levelFraction(progress: { xp: number; levelXp: number; nextLevelXp: number | null }): number {
  if (progress.nextLevelXp === null || progress.nextLevelXp <= progress.levelXp) return 1;
  return Math.max(0, Math.min(1, (progress.xp - progress.levelXp) / (progress.nextLevelXp - progress.levelXp)));
}
