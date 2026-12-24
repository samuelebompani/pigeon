import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PIGEON_FOODS, PIGEON_LIFE_STAGES, PIGEON_PERSONALITIES, pigeonAllAccessories } from '@pigeon/shared';
import poses from '../art/pip-poses.json';
import { dayPart, idlePool, levelFraction, nextMoment, PetMeter, type Mood } from './life';
import { partBounds, pathPoints, type PartShape } from './part-bounds';

const BANDS = ['content', 'hungry', 'desperate'] as const;
const PARTS = ['dawn', 'day', 'dusk', 'night'] as const;
const moods = (): Mood[] => [...PIGEON_PERSONALITIES, null].flatMap((personality) => [...PIGEON_LIFE_STAGES, null].flatMap((stage) =>
  BANDS.flatMap((band) => PARTS.map((part) => ({ personality, stage, band, part })))));

test('the pigeon in the nest is never sad, whatever the mood, the age and the appetite', () => {
  for (const mood of moods()) {
    const pool = idlePool(mood);
    assert.ok(pool.length > 0);
    assert.ok(!pool.includes('sad'), JSON.stringify(mood));
  }
});

test('every moment has a length, and two walks never follow each other', () => {
  for (const mood of moods()) {
    let previous: ReturnType<typeof nextMoment>['animation'] | null = null;
    for (let i = 0; i < 30; i += 1) {
      const moment = nextMoment(mood, previous);
      if (moment.walkTo === null) assert.ok(moment.ms >= 2000 && moment.ms <= 16000);
      else assert.ok(moment.walkTo >= 0 && moment.walkTo <= 1);
      assert.ok(!(previous === 'walk' && moment.animation === 'walk'));
      previous = moment.animation;
    }
  }
});

test('the sky follows the clock', () => {
  assert.deepEqual([0, 5, 6, 8, 12, 18, 20, 21, 23].map(dayPart), ['night', 'night', 'dawn', 'day', 'day', 'dusk', 'dusk', 'night', 'night']);
});

test('a long stroke is one cuddle, and hearts come on the way', () => {
  const meter = new PetMeter();
  const answers = Array.from({ length: 40 }, () => meter.stroke(10));
  assert.equal(answers.filter((a) => a.cuddle).length, 1);
  assert.ok(answers.filter((a) => a.heart).length >= 8);
  meter.end();
  assert.equal(meter.stroke(20).cuddle, false);
});

test('three quick taps are a cuddle, slow ones are not', () => {
  const meter = new PetMeter();
  assert.deepEqual([0, 300, 600, 900].map((ms) => meter.tap(ms + 5000).cuddle), [false, false, true, false]);
  const slow = new PetMeter();
  assert.ok([1, 2, 3, 4].every((i) => !slow.tap(i * 5000).cuddle));
});

test('the level bar stays between empty and full', () => {
  assert.equal(levelFraction({ xp: 60, levelXp: 50, nextLevelXp: 100 }), 0.2);
  assert.equal(levelFraction({ xp: 9999, levelXp: 50, nextLevelXp: null }), 1);
  assert.equal(levelFraction({ xp: 0, levelXp: 50, nextLevelXp: 100 }), 0);
});

test('every accessory and food can be cut out of the drawings', () => {
  const pool = poses.pool as unknown as PartShape[][];
  const all = poses.poses as unknown as Record<string, Array<[string, number, number[]]>>;
  for (const part of [...pigeonAllAccessories().map((a) => `acc_${a}`), ...PIGEON_FOODS.map((f) => `food_${f}`)]) {
    const layers = (part.startsWith('food_') ? all.eat : all.idle).filter(([name]) => name === part);
    assert.ok(layers.length > 0, part);
    const [x, y, side] = partBounds(layers.map(([, d, matrix]) => ({ shapes: pool[d], matrix }))).split(' ').map(Number);
    assert.ok(side > 10 && side < 400 && x > -100 && y > -100, `${part}: ${x} ${y} ${side}`);
  }
});

test('paths are read with their circles', () => {
  const points = pathPoints('M10 10a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z');
  assert.equal(Math.max(...points.map(([, y]) => y)), 15);
  assert.equal(Math.max(...points.map(([x]) => x)), 20);
});
