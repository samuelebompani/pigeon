import test from 'node:test';
import assert from 'node:assert/strict';
import {
  currentHunger,
  hungerAfterFeed,
  hungerBand,
  normalisePigeonStyle,
  pickSpeechPhrase,
  speakGapSeconds,
  speechPhrases,
  pipStyle,
} from './index';

test('hunger grows by 5 every 40 minutes and caps at 100', () => {
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
  const row = new Date(t0);
  assert.equal(currentHunger(30, row, t0), 30);
  assert.equal(currentHunger(30, row, t0 + 39 * 60_000), 30);
  assert.equal(currentHunger(30, row, t0 + 40 * 60_000), 35);
  assert.equal(currentHunger(30, row, t0 + 24 * 3600_000), 100);
  assert.equal(currentHunger(30, '2026-01-01 00:00:00', t0 + 80 * 60_000), 40);
});

test('feeding removes 40 hunger points, never below 0', () => {
  assert.equal(hungerAfterFeed(80), 40);
  assert.equal(hungerAfterFeed(10), 0);
});

test('hunger bands', () => {
  assert.equal(hungerBand(0), 'content');
  assert.equal(hungerBand(39), 'content');
  assert.equal(hungerBand(40), 'hungry');
  assert.equal(hungerBand(79), 'hungry');
  assert.equal(hungerBand(80), 'desperate');
});

test('speak gaps are deterministic and hunger-dependent', () => {
  const content = speakGapSeconds('content', 1234);
  assert.ok(content >= 3600 && content <= 4800);
  assert.equal(content, speakGapSeconds('content', 1234));
  const desperate = speakGapSeconds('desperate', 5);
  assert.ok(desperate >= 1080 && desperate <= 1500);
});

test('pigeon only coos', () => {
  for (const personality of ['grumpy', 'affectionate', 'chaotic', 'lazy', 'dramatic']) {
    for (const band of ['content', 'hungry', 'desperate'] as const) {
      const phrase = pickSpeechPhrase(personality, band, () => 0.5);
      assert.ok(speechPhrases(personality, band).includes(phrase));
      assert.match(phrase.toLowerCase(), /^[a-z.\-!?~ ]+$/);
    }
  }
});

test('style normalisation keeps one accessory per zone and falls back on unknown values', () => {
  const style = normalisePigeonStyle({
    color: 'rosa',
    eyes: 'viola',
    food: 'pizza',
    accessories: ['crown', 'shoes', 'crown', 'unknown', 'glasses'],
  });
  assert.deepEqual(style, {
    color: 'rosa',
    eyes: 'viola',
    food: 'pizza',
    accessories: ['crown', 'glasses', 'shoes'],
  });
  const fallback = normalisePigeonStyle({ color: 'rainbow', food: 'rocks', eyes: 'pink' });
  assert.deepEqual(fallback, { color: 'grigio', eyes: null, food: 'panettone', accessories: [] });
});

test('pipStyle recolours and hides layers without mutating the source', () => {
  const json = {
    layers: [
      { nm: 'body', shapes: [{ ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] } }] },
      { nm: 'acc_crown', shapes: [] },
      { nm: 'acc_skates', shapes: [] },
      { nm: 'food_pizza', shapes: [] },
      { nm: 'toes', shapes: [] },
    ],
  };
  const snapshot = JSON.stringify(json);
  const out = pipStyle(json, { color: 'rosa', accessories: ['crown'], food: 'pizza' });
  assert.equal(JSON.stringify(json), snapshot);
  assert.ok(out.layers.some((l: any) => l.nm === 'acc_crown'));
  assert.ok(out.layers.some((l: any) => l.nm === 'food_pizza'));
  assert.ok(out.layers.some((l: any) => l.nm === 'toes')); // no footwear: toes stay

  const shod = pipStyle(json, { accessories: ['skates'] });
  assert.ok(shod.layers.some((l: any) => l.nm === 'acc_skates'));
  assert.ok(!shod.layers.some((l: any) => l.nm === 'toes')); // shoes on: toes hidden
});

test('pipStyle always puts skates on when Pip is skating', () => {
  const json = {
    nm: 'Pip skate',
    layers: [
      { nm: 'body', shapes: [] },
      { nm: 'acc_shoes', hd: true, shapes: [] },
      { nm: 'acc_heels', hd: true, shapes: [] },
      { nm: 'acc_skates', hd: true, shapes: [] },
      { nm: 'toes', shapes: [] },
    ],
  };
  const skating = pipStyle(json, { accessories: ['shoes'] });
  assert.ok(skating.layers.some((l: any) => l.nm === 'acc_skates' && !l.hd));
  assert.ok(!skating.layers.some((l: any) => l.nm === 'acc_shoes'));
  assert.ok(!skating.layers.some((l: any) => l.nm === 'toes'));
});
