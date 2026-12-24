import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MESSAGE_STICKERS, pigeonAllAccessories } from '@pigeon/shared';
import { easingFor, flightCurve, walkCurve } from './flight-plan';
import { Lru } from './lru';
import { PipBudget } from './pip-budget';
import { PIP_DURATION_MS } from './pip-meta';
import poses from './pip-poses.json';

test('the cache forgets the entry that was not used for the longest time', () => {
  const cache = new Lru<number>(2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.getOrCreate('a', () => 9), 1);
  assert.equal(cache.size, 2);
});

test('two pigeons move at most: priority first, then the latest', () => {
  const budget = new PipBudget(2);
  budget.request('sticker1', 0);
  budget.request('sticker2', 0);
  budget.request('sticker3', 0);
  assert.deepEqual(['sticker1', 'sticker2', 'sticker3'].map((id) => budget.has(id)), [false, true, true]);
  budget.request('flying', 10);
  assert.deepEqual(['flying', 'sticker3', 'sticker2'].map((id) => budget.has(id)), [true, true, false]);
  budget.request('sticker4', 0);
  assert.ok(budget.has('flying') && budget.has('sticker4') && !budget.has('sticker3'));
  budget.release('sticker4');
  budget.release('flying');
  assert.ok(budget.has('sticker3') && budget.has('sticker2') && !budget.has('sticker1'));
});

test('listeners hear only real changes', () => {
  const budget = new PipBudget(1);
  let calls = 0;
  budget.subscribe(() => { calls += 1; });
  budget.request('a', 5);
  budget.request('a', 5);
  budget.request('b', 1);
  budget.release('b');
  assert.equal(calls, 1);
});

test('flights start and end where they should, level, and stay near the area', () => {
  const edges = { minX: 0, maxX: 300, minY: 0, maxY: 500 };
  for (let i = 0; i < 200; i += 1) {
    const from = { x: Math.random() * 300, y: Math.random() * 500 };
    const to = { x: Math.random() * 300, y: Math.random() * 500 };
    const curve = flightCurve(from, to, edges, { scaleFrom: 0.5, scaleTo: 1, facing: 1 });
    const start = { ...curve(0) };
    const end = curve(1);
    assert.ok(Math.hypot(start.x - from.x, start.y - from.y) < 1e-6 && Math.hypot(end.x - to.x, end.y - to.y) < 1e-6);
    assert.ok(start.rotate === 0 && Math.abs(end.rotate) === 0 && start.scale === 0.5 && end.scale === 1);
    for (let t = 0; t <= 1; t += 0.05) {
      const p = curve(t);
      assert.ok(p.x >= -6 && p.x <= 306 && p.y >= -6 && p.y <= 506 && Math.abs(p.rotate) <= 14);
    }
  }
});

test('an easing replays the curve, also when it ends where it began', () => {
  const from = { x: 10, y: 20, scale: 1, rotate: 0 };
  const curve = walkCurve(from, 90, 1);
  for (const axis of ['x', 'y', 'scale', 'rotate'] as const) {
    const { toValue, easing } = easingFor(from, curve, axis);
    for (const t of [0, 0.1, 0.37, 0.5, 0.99]) {
      assert.ok(Math.abs(from[axis] + easing(t) * (toValue - from[axis]) - curve(t)[axis]) < 1e-6, `${axis} at ${t}`);
    }
    assert.ok(Math.abs(toValue - curve(1)[axis]) <= 0.0101);
  }
});

test('every sticker has a pose and a length, and every pose can wear every accessory', () => {
  const names = poses.poses as unknown as Record<string, [string, number, number[]][]>;
  for (const pose of [...MESSAGE_STICKERS, 'front']) {
    const layers = new Set((names[pose] ?? []).map(([name]) => name));
    const missing = pigeonAllAccessories().filter((id) => !layers.has(`acc_${id}`));
    assert.deepEqual(missing.filter((id) => pose !== 'skate' || !['shoes', 'heels', 'rain_boots'].includes(id)), [], pose);
    if (pose !== 'front') assert.ok(PIP_DURATION_MS[pose] > 0, pose);
  }
});
