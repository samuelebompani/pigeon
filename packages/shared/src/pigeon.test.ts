import test from 'node:test';
import assert from 'node:assert/strict';
import {
  behaviourProfile,
  currentHunger,
  hungerAfterFeed,
  hungerBand,
  normalisePigeonStyle,
  personalityProfile,
  pigeonStage,
  PIGEON_LIFE_STAGES,
  PIGEON_PERSONALITIES,
  PIGEON_PERSONALITY_PROFILES,
  PIGEON_STAGE_PROFILES,
  ALL_LINES,
  pickSpeechPhrase,
  pigeonVoice,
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

test('pigeons make sounds and never talk', () => {
  const seen = new Set<string>();
  for (const [sound, it, en] of ALL_LINES) {
    // Only letters that make up coo, cu-cuuu, grr, caaw, nom, gulp, zzz, frrr, mh, psst.
    for (const word of sound.toLowerCase().split(/[^a-z]+/).filter(Boolean)) {
      assert.match(word, /^(co+|cu+|gr+|ca+w?|a+h|nom|gulp|z+|fr+|mh|oh|psst|(coo)+)$/, sound);
    }
    assert.ok(it && en && !it.includes('\n') && it.length <= 60, it);
    assert.ok(!seen.has(it), `twice: ${it}`);
    seen.add(it);
  }
  const content = pickSpeechPhrase('lazy', 'content', () => 0);
  assert.deepEqual(pigeonVoice(content, 'en'), { sound: '…coo', gesture: 'yawns and turns over' });
  assert.deepEqual(pigeonVoice('coo. permesso. coo.', 'en'), { sound: 'coo. permesso. coo.', gesture: null });
});

test('every personality has something to say at every hunger', () => {
  for (const personality of ['grumpy', 'affectionate', 'chaotic', 'lazy', 'dramatic']) {
    for (const band of ['content', 'hungry', 'desperate'] as const) {
      const phrase = pickSpeechPhrase(personality, band, () => 0.5);
      assert.ok(speechPhrases(personality, band).includes(phrase));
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

test('every personality has a complete behaviour profile', () => {
  for (const personality of PIGEON_PERSONALITIES) {
    const profile = PIGEON_PERSONALITY_PROFILES[personality];
    assert.ok(profile);
    assert.ok(profile.cooGapFactor > 0.5 && profile.cooGapFactor < 2);
    assert.ok(profile.animationSpeed > 0.5 && profile.animationSpeed <= 1.5);
    assert.ok(profile.idleAnimations.length >= 3);
    assert.equal(profile.feedAnimations[profile.feedAnimations.length - 1], 'eat');
    assert.ok(profile.flyAnimation);
  }
  // Unknown / missing personalities fall back safely.
  assert.deepEqual(personalityProfile(null), PIGEON_PERSONALITY_PROFILES.chaotic);
  assert.deepEqual(personalityProfile('nope'), PIGEON_PERSONALITY_PROFILES.chaotic);
});

test('personality affects how often Pip coos', () => {
  const seed = 111;
  const affectionate = speakGapSeconds('content', seed, 'affectionate');
  const grumpy = speakGapSeconds('content', seed, 'grumpy');
  const lazy = speakGapSeconds('content', seed, 'lazy');
  const chaotic = speakGapSeconds('content', seed, 'chaotic');
  assert.ok(lazy > grumpy && grumpy > affectionate && affectionate > chaotic);
  // Without a personality the gap is unchanged (backward compatible).
  assert.equal(speakGapSeconds('content', seed), speakGapSeconds('content', seed, null));
});

test('life stage is a fixed trait and normalises safely', () => {
  for (const stage of PIGEON_LIFE_STAGES) {
    assert.equal(pigeonStage(stage), stage);
  }
  assert.equal(pigeonStage('nope'), 'adult');
  assert.equal(pigeonStage(null), 'adult');
  assert.equal(pigeonStage(42), 'adult');
});

test('life stage and personality compose into one behaviour profile', () => {
  for (const stage of PIGEON_LIFE_STAGES) {
    assert.ok(PIGEON_STAGE_PROFILES[stage]);
  }
  const adult = behaviourProfile('chaotic', 'adult');
  assert.deepEqual(adult, personalityProfile('chaotic'));
  const baby = behaviourProfile('chaotic', 'baby');
  const elder = behaviourProfile('chaotic', 'elder');
  assert.ok(baby.animationSpeed > adult.animationSpeed);
  assert.ok(elder.animationSpeed < adult.animationSpeed);
  assert.ok(baby.cooGapFactor < adult.cooGapFactor);
  assert.ok(elder.cooGapFactor > adult.cooGapFactor);
  assert.ok(elder.idleAnimations.includes('sleep'));
  // No duplicate animations after merging.
  assert.equal(new Set(elder.idleAnimations).size, elder.idleAnimations.length);
});

test('life stage affects how often Pip coos, on top of personality', () => {
  const seed = 111;
  const baby = speakGapSeconds('content', seed, 'chaotic', 'baby');
  const adult = speakGapSeconds('content', seed, 'chaotic', 'adult');
  const elder = speakGapSeconds('content', seed, 'chaotic', 'elder');
  assert.ok(baby < adult && adult < elder);
  assert.equal(speakGapSeconds('content', seed, 'chaotic'), adult);
});
