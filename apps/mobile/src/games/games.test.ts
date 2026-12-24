import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAME_MAX_SCORE, GAME_MIN_GAP_S } from '@pigeon/shared';
import {
  CRUMBS_SECONDS, CRUMBS_WIDTH, isSilly, itemX, multiplierFor, newCrumbs, spawnGap, stepCrumbs, type CrumbsState,
} from './crumbs';
import { FixedSteps, STEP_S } from './loop';
import {
  autopilot, flap, gateGap, metresOf, newRace, RACE_FEATHERS, RACE_MAX_SNACKS, RACE_METRES, raceScore, raceSpeed, SNACK_POINTS, stepRace,
} from './race';
import { seededRng } from './rng';
import { nextRival, rank, submitDelay, validScore } from './scoring';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

function playCrumbs(seed: number, choose: (state: CrumbsState) => number | null): CrumbsState {
  const state = newCrumbs(seed);
  while (!state.over) stepCrumbs(state, { target: choose(state), direction: 0 }, STEP_S);
  return state;
}
/** Runs to the lowest treat, and away from silly things that are about to land. */
const greedy = (state: CrumbsState): number | null => {
  const danger = state.items.find((i) => isSilly(i.kind) && i.y > state.height - 190 && Math.abs(itemX(i) - state.bird.x) < 50);
  if (danger) return state.bird.x + (itemX(danger) > state.bird.x ? -70 : 70);
  const next = state.items.filter((i) => !isSilly(i.kind) && i.y < state.height - 30).sort((a, b) => b.y - a.y)[0];
  return next ? itemX(next) : null;
};

test('random numbers repeat with the same seed and stay between 0 and 1', () => {
  const [a, b, c] = [seededRng(5), seededRng(5), seededRng(6)];
  const first = Array.from({ length: 500 }, a);
  assert.deepEqual(first, Array.from({ length: 500 }, b));
  assert.notDeepEqual(first, Array.from({ length: 500 }, c));
  assert.ok(first.every((n) => n >= 0 && n < 1));
});

test('crumbs: the same seed and moves give the same game', () => {
  assert.equal(playCrumbs(11, greedy).score, playCrumbs(11, greedy).score);
});

test('crumbs: a game lasts 45 seconds, longer than the shortest time the server accepts', () => {
  const state = playCrumbs(3, () => null);
  assert.ok(Math.abs(state.time - CRUMBS_SECONDS) < 0.05);
  assert.ok(state.time > GAME_MIN_GAP_S.crumbs);
});

test('crumbs: scores stay in the limits, and playing well is worth it', () => {
  let best = 0;
  for (const seed of SEEDS) {
    const good = playCrumbs(seed, greedy).score;
    const still = playCrumbs(seed, () => null).score;
    assert.ok(good <= GAME_MAX_SCORE.crumbs && Number.isInteger(good));
    assert.ok(still >= 0 && good > still, `seed ${seed}: ${good} against ${still}`);
    best = Math.max(best, good);
  }
  assert.ok(best > 90, `a good player should do well, best was ${best}`);
});

test('crumbs: the score never goes over the limit, even from just below it', () => {
  const state = newCrumbs(4);
  state.score = GAME_MAX_SCORE.crumbs - 1;
  state.streak = 40;
  state.items = [{ id: 99, kind: 'gold', x: state.bird.x, y: state.height - 60, speed: 0.1, spin: 0, sway: 0, age: 0 }];
  const events = stepCrumbs(state, { target: null, direction: 0 }, STEP_S);
  assert.equal(state.score, GAME_MAX_SCORE.crumbs);
  assert.ok(events.some((e) => e.type === 'catch' && e.points === 1));
});

test('crumbs: a silly thing takes points, ends the streak and never goes below zero', () => {
  const state = newCrumbs(4);
  state.score = 1;
  state.streak = 12;
  state.items = [{ id: 99, kind: 'boot', x: state.bird.x, y: state.height - 60, speed: 0.1, spin: 0, sway: 0, age: 0 }];
  stepCrumbs(state, { target: null, direction: 0 }, STEP_S);
  assert.equal(state.score, 0);
  assert.equal(state.streak, 0);
  assert.ok(state.bird.stun > 0);
});

test('crumbs: the pigeon stays on screen, whatever the finger does', () => {
  const state = newCrumbs(8);
  for (let i = 0; i < 1200; i += 1) {
    stepCrumbs(state, { target: i % 400 < 200 ? -9999 : 9999, direction: 0 }, STEP_S);
    assert.ok(state.bird.x >= 0 && state.bird.x <= CRUMBS_WIDTH);
  }
});

test('crumbs: it gets harder', () => {
  assert.ok(spawnGap(40) < spawnGap(20) && spawnGap(20) < spawnGap(1));
  assert.deepEqual([0, 9, 10, 24, 25].map(multiplierFor), [1, 1, 2, 2, 3]);
});

function playRace(seed: number, pilot: (state: ReturnType<typeof newRace>) => boolean) {
  const state = newRace(seed);
  while (!state.over && state.time < 300) {
    if (pilot(state)) flap(state);
    stepRace(state, STEP_S);
  }
  return state;
}

test('race: the highest possible score is exactly the server limit', () => {
  assert.equal(RACE_METRES + RACE_MAX_SNACKS * SNACK_POINTS, GAME_MAX_SCORE.race);
  assert.ok(Number.isInteger(RACE_MAX_SNACKS));
});

test('race: every city can be crossed, so a crash is never the fault of the map', () => {
  let finished = 0;
  for (const seed of SEEDS) {
    const state = playRace(seed, autopilot);
    if (state.finished) finished += 1;
    assert.ok(raceScore(state) <= GAME_MAX_SCORE.race);
  }
  assert.ok(finished >= SEEDS.length * 0.9, `${finished} of ${SEEDS.length} arrived`);
});

test('race: even the worst game is longer than the shortest time the server accepts', () => {
  const worst = Math.min(...SEEDS.flatMap((seed) => [
    playRace(seed, () => false).time, playRace(seed, () => true).time, playRace(seed, (s) => s.bird.y > 540).time,
  ]));
  assert.ok(worst > GAME_MIN_GAP_S.race, `shortest was ${worst.toFixed(1)} s`);
});

test('race: a crash costs one feather, then there is a safe moment', () => {
  const state = newRace(2);
  let hits = 0;
  while (hits === 0 && !state.over) hits += stepRace(state, STEP_S).filter((e) => e.type === 'hit').length;
  assert.equal(state.feathers, RACE_FEATHERS - 1);
  assert.ok(state.bird.safe > 1);
});

test('race: it gets faster and narrower', () => {
  assert.ok(raceSpeed(1000) > raceSpeed(100));
  assert.ok(gateGap(1000) < gateGap(100));
  assert.equal(metresOf({ distance: 1e9 }), RACE_METRES);
});

test('fixed steps: the same time gives the same steps on any screen', () => {
  const run = (hz: number) => {
    const clock = new FixedSteps();
    let steps = 0;
    for (let i = 0; i <= hz * 2; i += 1) steps += clock.take((i * 1000) / hz);
    return steps;
  };
  for (const hz of [30, 60, 90, 120, 144]) assert.ok(Math.abs(run(hz) - 240) <= 1, `${hz} Hz gave ${run(hz)}`);
});

test('fixed steps: a pause does not make the game jump', () => {
  const clock = new FixedSteps();
  clock.take(0);
  assert.ok(clock.take(60_000) <= 12);
  clock.reset();
  assert.equal(clock.take(999_999), 0);
});

test('scores are whole numbers inside the limits', () => {
  assert.equal(validScore('crumbs', 9999), 400);
  assert.equal(validScore('race', 12.9), 12);
  assert.equal(validScore('race', -4), 0);
  assert.equal(validScore('race', Number.NaN), 0);
});

test('a score waits until the server can take it', () => {
  assert.equal(submitDelay('race', null, 1000), 0);
  assert.equal(submitDelay('race', 1000, 1000 + 60_000), 0);
  const wait = submitDelay('race', 10_000, 12_000);
  assert.ok(wait >= 3000 && wait <= 3400);
  assert.ok(submitDelay('race', 9e12, 1000) <= 5400);
});

test('the board shares places and finds the next rival', () => {
  const user = (id: number) => ({ id }) as never;
  const board = [{ user: user(1), score: 50 }, { user: user(2), score: 80 }, { user: user(3), score: 50 }];
  assert.deepEqual(rank(board, 1).map((e) => [e.place, e.me]), [[1, false], [2, true], [2, false]]);
  assert.equal(nextRival(board, 1, 60)?.score, 80);
  assert.equal(nextRival(board, 1, 90), null);
});
