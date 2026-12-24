// "Briciole": food falls from the sky for 45 seconds. No React, no clock: step() is all there is.
import { GAME_MAX_SCORE } from '@pigeon/shared';
import { between, clamp, lerp, pick, seededRng, type Rng } from './rng';

export const CRUMBS_SECONDS = 45;
/** The world is always this wide; its height follows the screen. */
export const CRUMBS_WIDTH = 360;
export const BIRD_HALF = 34;
const BIRD_TOP = 84;
const EDGE = 26;
const BIRD_SPEED = 560;
const STUN_S = 0.8;
export const SILLY_PENALTY = 3;

export const TREATS = ['crumb', 'bread', 'croissant', 'gold'] as const;
export const SILLY = ['sock', 'clock', 'boot'] as const;
export type Treat = (typeof TREATS)[number];
export type Silly = (typeof SILLY)[number];
export type CrumbKind = Treat | Silly;
export const TREAT_POINTS: Record<Treat, number> = { crumb: 1, bread: 2, croissant: 3, gold: 6 };
export const isSilly = (kind: CrumbKind): kind is Silly => (SILLY as readonly string[]).includes(kind);

export type CrumbItem = { id: number; kind: CrumbKind; x: number; y: number; speed: number; spin: number; sway: number; age: number };
export type CrumbEvent =
  | { type: 'spawn' | 'gone'; id: number }
  | { type: 'catch'; id: number; kind: Treat; points: number; x: number; y: number }
  | { type: 'bump'; id: number; kind: Silly; lost: number; x: number; y: number }
  | { type: 'streak'; multiplier: number }
  | { type: 'over' };

export type CrumbsState = {
  rng: Rng; height: number; time: number; over: boolean;
  bird: { x: number; dir: 1 | -1; moving: boolean; stun: number };
  items: CrumbItem[]; nextId: number; nextSpawn: number;
  score: number; streak: number; caught: number; bestStreak: number;
};
/** `target`: where the finger is, in world units. `direction`: arrow keys. */
export type CrumbsInput = { target: number | null; direction: -1 | 0 | 1 };

export function newCrumbs(seed: number, height = 600): CrumbsState {
  return {
    rng: seededRng(seed), height: clamp(height, 380, 900), time: 0, over: false,
    bird: { x: CRUMBS_WIDTH / 2, dir: 1, moving: false, stun: 0 },
    items: [], nextId: 1, nextSpawn: 0.5, score: 0, streak: 0, caught: 0, bestStreak: 0,
  };
}

/** Points are doubled after 10 treats in a row and tripled after 25. Only silly things break the row. */
export const multiplierFor = (streak: number): number => (streak >= 25 ? 3 : streak >= 10 ? 2 : 1);

/** Seconds between two falling things. The last ten seconds are a feast. */
export function spawnGap(time: number): number {
  return time > CRUMBS_SECONDS - 10 ? 0.36 : lerp(0.85, 0.46, time / (CRUMBS_SECONDS - 10));
}
/** Share of the height travelled in a second. */
export const fallSpeed = (time: number): number => lerp(0.34, 0.62, time / CRUMBS_SECONDS);
/** The first seconds are only good things. */
export const sillyChance = (time: number): number => (time < 5 ? 0 : lerp(0.16, 0.3, (time - 5) / 30));

function spawn(state: CrumbsState, events: CrumbEvent[]): void {
  const { rng, time } = state;
  let kind: CrumbKind;
  if (rng() < sillyChance(time)) kind = pick(rng, SILLY);
  else {
    const roll = rng();
    kind = roll < 0.52 ? 'crumb' : roll < 0.8 ? 'bread' : roll < 0.955 ? 'croissant' : 'gold';
  }
  const item: CrumbItem = {
    id: state.nextId, kind, x: between(rng, EDGE, CRUMBS_WIDTH - EDGE), y: -30,
    speed: fallSpeed(time) * between(rng, 0.88, 1.14) * (kind === 'gold' ? 1.2 : 1),
    spin: between(rng, -110, 110), sway: rng() < 0.3 ? between(rng, 8, 22) : 0, age: 0,
  };
  state.nextId += 1;
  state.items.push(item);
  events.push({ type: 'spawn', id: item.id });
}

export const itemX = (item: CrumbItem): number => clamp(item.x + Math.sin(item.age * 2.6) * item.sway, 14, CRUMBS_WIDTH - 14);

/** Moves the world by `dt` seconds. Changes `state` and says what happened. */
export function stepCrumbs(state: CrumbsState, input: CrumbsInput, dt: number): CrumbEvent[] {
  const events: CrumbEvent[] = [];
  if (state.over) return events;
  state.time += dt;

  const { bird } = state;
  bird.stun = Math.max(0, bird.stun - dt);
  const reach = BIRD_SPEED * dt * (bird.stun > 0 ? 0.25 : 1);
  let move = 0;
  if (input.direction !== 0) move = input.direction * reach;
  else if (input.target !== null) move = clamp(input.target - bird.x, -reach, reach);
  const before = bird.x;
  bird.x = clamp(bird.x + move, EDGE, CRUMBS_WIDTH - EDGE);
  bird.moving = Math.abs(bird.x - before) > reach * 0.08;
  if (Math.abs(move) > reach * 0.3) bird.dir = move > 0 ? 1 : -1;

  if (state.time < CRUMBS_SECONDS - 1.2) {
    state.nextSpawn -= dt;
    if (state.nextSpawn <= 0) {
      spawn(state, events);
      state.nextSpawn += spawnGap(state.time);
    }
  }

  const left: CrumbItem[] = [];
  for (const item of state.items) {
    item.age += dt;
    item.y += item.speed * state.height * dt;
    const x = itemX(item);
    const inReach = item.y > state.height - BIRD_TOP && item.y < state.height - 14 && Math.abs(x - bird.x) < BIRD_HALF + 8;
    if (inReach && !isSilly(item.kind)) {
      state.streak += 1;
      state.caught += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      const multiplier = multiplierFor(state.streak);
      const points = Math.min(TREAT_POINTS[item.kind] * multiplier, GAME_MAX_SCORE.crumbs - state.score);
      state.score += points;
      events.push({ type: 'catch', id: item.id, kind: item.kind, points, x, y: item.y });
      if (multiplier > multiplierFor(state.streak - 1)) events.push({ type: 'streak', multiplier });
    } else if (inReach && isSilly(item.kind) && Math.abs(x - bird.x) < BIRD_HALF - 4) {
      const lost = Math.min(SILLY_PENALTY, state.score);
      state.score -= lost;
      state.streak = 0;
      bird.stun = STUN_S;
      events.push({ type: 'bump', id: item.id, kind: item.kind, lost, x, y: item.y });
    } else if (item.y > state.height + 30) events.push({ type: 'gone', id: item.id });
    else left.push(item);
  }
  state.items = left;

  if (state.time >= CRUMBS_SECONDS) {
    state.over = true;
    events.push({ type: 'over' });
  }
  return events;
}
