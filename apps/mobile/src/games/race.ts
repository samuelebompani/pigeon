// "Gran Premio": tap to flap, pass between the houses and the race banners. No React, no clock.
import { GAME_MAX_SCORE } from '@pigeon/shared';
import { between, clamp, lerp, seededRng, type Rng } from './rng';

export const RACE_HEIGHT = 600;
/** The street: the pigeon bounces on it and nothing bad happens. */
export const RACE_FLOOR = RACE_HEIGHT - 40;
export const RACE_BIRD_X = 96;
export const RACE_METRES = 1500;
export const RACE_FEATHERS = 3;
export const SNACK_POINTS = 10;
/** 1500 metres and 50 snacks of 10 points: exactly the highest score the server accepts. */
export const RACE_MAX_SNACKS = (GAME_MAX_SCORE.race - RACE_METRES) / SNACK_POINTS;
const UNITS_PER_METRE = 10;
const GRAVITY = 1350;
const FLAP = -430;
const MAX_FALL = 560;
const BIRD_R = 19;
export const GATE_WIDTH = 64;
const SAFE_S = 1.5;

export type RaceGate = { id: number; x: number; gapY: number; gap: number; look: number; hit: boolean };
export type RaceSnack = { id: number; x: number; y: number };
export type RaceEvent =
  | { type: 'gate' | 'gateGone' | 'snack' | 'snackGone' | 'pass'; id: number }
  | { type: 'eat'; id: number; points: number; x: number; y: number }
  | { type: 'flap' }
  | { type: 'hit'; feathers: number }
  | { type: 'over'; finished: boolean };

export type RaceState = {
  rng: Rng; width: number; time: number; distance: number; over: boolean; finished: boolean;
  bird: { y: number; vy: number; safe: number };
  gates: RaceGate[]; snacks: RaceSnack[]; nextId: number; nextGate: number; lastGap: number;
  feathers: number; eaten: number;
};

export function newRace(seed: number, width = 360): RaceState {
  return {
    rng: seededRng(seed), width: clamp(width, 280, 1100), time: 0, distance: 0, over: false, finished: false,
    bird: { y: RACE_HEIGHT * 0.42, vy: 0, safe: 0 },
    gates: [], snacks: [], nextId: 1, nextGate: Math.max(430, width * 0.9), lastGap: RACE_HEIGHT * 0.45,
    feathers: RACE_FEATHERS, eaten: 0,
  };
}

const share = (metres: number): number => metres / RACE_METRES;
export const metresOf = (state: Pick<RaceState, 'distance'>): number => Math.min(RACE_METRES, state.distance / UNITS_PER_METRE);
/** Units per second. */
export const raceSpeed = (metres: number): number => lerp(155, 250, share(metres));
export const gateGap = (metres: number): number => lerp(232, 164, share(metres));
export const gateSpacing = (metres: number): number => lerp(300, 330, share(metres));
export const raceScore = (state: RaceState): number =>
  Math.min(GAME_MAX_SCORE.race, Math.floor(metresOf(state)) + state.eaten * SNACK_POINTS);

/** One wing beat. Works at any time, also twice in a row. */
export function flap(state: RaceState): void {
  if (!state.over) state.bird.vy = FLAP;
}

function addGate(state: RaceState, events: RaceEvent[]): void {
  const metres = metresOf(state);
  const gap = gateGap(metres);
  const low = 60 + gap / 2;
  const high = RACE_FLOOR - 70 - gap / 2;
  // The next opening is never further than the pigeon can climb or dive in the time it has.
  const reach = lerp(130, 210, share(metres));
  const gapY = clamp(state.lastGap + between(state.rng, -reach, reach), low, high);
  const gate: RaceGate = { id: state.nextId, x: state.width + GATE_WIDTH, gapY, gap, look: Math.floor(state.rng() * 1000), hit: false };
  state.nextId += 1;
  state.gates.push(gate);
  events.push({ type: 'gate', id: gate.id });
  const spacing = gateSpacing(metres);
  if (state.rng() < 0.96) {
    // Half way to the next gate, near the line between the two openings.
    const snack = { id: state.nextId, x: gate.x + spacing / 2, y: clamp(gapY + between(state.rng, -70, 70), 60, RACE_FLOOR - 50) };
    state.nextId += 1;
    state.snacks.push(snack);
    events.push({ type: 'snack', id: snack.id });
  }
  state.lastGap = gapY;
  state.nextGate += spacing;
}

function touches(gate: RaceGate, y: number): boolean {
  if (Math.abs(gate.x - RACE_BIRD_X) > GATE_WIDTH / 2 + BIRD_R - 5) return false;
  return y - BIRD_R < gate.gapY - gate.gap / 2 || y + BIRD_R > gate.gapY + gate.gap / 2;
}

/** Moves the world by `dt` seconds. Changes `state` and says what happened. */
export function stepRace(state: RaceState, dt: number): RaceEvent[] {
  const events: RaceEvent[] = [];
  if (state.over) return events;
  state.time += dt;
  const move = raceSpeed(metresOf(state)) * dt;
  state.distance += move;

  const { bird } = state;
  bird.safe = Math.max(0, bird.safe - dt);
  bird.vy = Math.min(MAX_FALL, bird.vy + GRAVITY * dt);
  bird.y += bird.vy * dt;
  if (bird.y < BIRD_R + 6) {
    bird.y = BIRD_R + 6;
    bird.vy = Math.max(0, bird.vy);
  }
  if (bird.y > RACE_FLOOR - BIRD_R) {
    bird.y = RACE_FLOOR - BIRD_R;
    bird.vy = FLAP * 0.55;
  }

  // Nothing new near the finish line, so the last metres are a lap of honour.
  if (state.distance >= state.nextGate && metresOf(state) < RACE_METRES - 60) addGate(state, events);

  state.gates = state.gates.filter((gate) => {
    const before = gate.x;
    gate.x -= move;
    if (before >= RACE_BIRD_X && gate.x < RACE_BIRD_X && !gate.hit) events.push({ type: 'pass', id: gate.id });
    if (!gate.hit && bird.safe === 0 && touches(gate, bird.y)) {
      gate.hit = true;
      bird.safe = SAFE_S;
      // A little help back to the opening.
      bird.vy = bird.y > gate.gapY ? FLAP * 0.9 : 60;
      state.feathers -= 1;
      events.push({ type: 'hit', feathers: state.feathers });
    }
    if (gate.x > -GATE_WIDTH) return true;
    events.push({ type: 'gateGone', id: gate.id });
    return false;
  });

  state.snacks = state.snacks.filter((snack) => {
    snack.x -= move;
    if (Math.hypot(snack.x - RACE_BIRD_X, snack.y - bird.y) < BIRD_R + 20) {
      const points = state.eaten < RACE_MAX_SNACKS ? SNACK_POINTS : 0;
      if (points) state.eaten += 1;
      events.push({ type: 'eat', id: snack.id, points, x: snack.x, y: snack.y });
      return false;
    }
    if (snack.x > -40) return true;
    events.push({ type: 'snackGone', id: snack.id });
    return false;
  });

  if (metresOf(state) >= RACE_METRES) state.finished = true;
  if (state.finished || state.feathers <= 0) {
    state.over = true;
    events.push({ type: 'over', finished: state.finished });
  }
  return events;
}

/** A simple pilot: flaps when the next opening is above. Used by the tests and by the demo in the tutorial. */
export function autopilot(state: RaceState): boolean {
  const next = state.gates.find((gate) => gate.x > RACE_BIRD_X - GATE_WIDTH / 2 - BIRD_R);
  const aim = next ? next.gapY + next.gap * 0.2 : RACE_HEIGHT * 0.45;
  return state.bird.y > aim && state.bird.vy > -60;
}
