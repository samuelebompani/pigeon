import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  MESSAGE_STICKERS, PIGEON_ACCESSORY_ZONES, PIGEON_COLORS, PIGEON_EYE_COLORS, PIGEON_FOODS,
  PIP_COLORS, PIP_EYES, pigeonAccessoryZones, pipOutfit, pipPartNames, pipStyle, pipWithParts, UNLOCKABLE_ACCESSORIES,
} from './index';

const LOTTIE = new URL('../../../apps/mobile/assets/lottie/', import.meta.url);
const PUBLIC = new URL('../../../apps/mobile/public/lottie/', import.meta.url);
const ALL_ACCESSORIES = [...Object.values(PIGEON_ACCESSORY_ZONES).flat(), ...Object.keys(UNLOCKABLE_ACCESSORIES)];
const NAMES = [...MESSAGE_STICKERS, 'flies-around'];

type Layer = { nm: string; hd?: boolean; z?: number; shapes?: unknown };
type Animation = { nm: string; op: number; layers: Layer[] };

const read = (name: string, base = LOTTIE) => JSON.parse(readFileSync(new URL(`pip-${name}.json`, base), 'utf8')) as Animation;
function readPart(name: string, part: string): Layer[] | null {
  const url = new URL(`parts/${name}/${part}.json`, LOTTIE);
  return existsSync(url) ? (JSON.parse(readFileSync(url, 'utf8')) as Layer[]) : null;
}
function countNodes(value: unknown): number {
  if (!value || typeof value !== 'object') return 1;
  return Object.values(value).reduce((sum: number, v) => sum + countNodes(v), 1);
}
const names = (animation: Animation) => animation.layers.map((l) => l.nm);
const hexToUnit = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

test('every animation has every accessory, in the file or as a part', () => {
  for (const name of NAMES) {
    const present = new Set(names(read(name)));
    for (const accessory of ALL_ACCESSORIES) {
      const layer = `acc_${accessory}`;
      assert.ok(present.has(layer) || readPart(name, layer), `${name} misses ${layer}`);
    }
  }
  const eat = new Set(names(read('eat')));
  for (const food of PIGEON_FOODS) assert.ok(eat.has(`food_${food}`) || readPart('eat', `food_${food}`), `no ${food}`);
});

test('animations stay light and the web copy matches the bundled one', () => {
  for (const name of NAMES) {
    const text = readFileSync(new URL(`pip-${name}.json`, LOTTIE), 'utf8');
    assert.ok(text.length <= 150 * 1024, `${name} is ${text.length} bytes`);
    assert.ok(countNodes(JSON.parse(text)) <= 30000, `${name} has too many nodes`);
    assert.equal(readFileSync(new URL(`pip-${name}.json`, PUBLIC), 'utf8'), text, `${name} differs on the web`);
  }
  assert.deepEqual(readdirSync(new URL('parts/', LOTTIE)).sort(), readdirSync(new URL('parts/', PUBLIC)).sort());
});

test('pipStyle never changes its input', () => {
  const idle = read('idle');
  const before = JSON.stringify(idle);
  pipStyle(idle, { color: 'nero', eyes: 'blu', accessories: ['crown'], stage: 'elder' });
  assert.equal(JSON.stringify(idle), before);
});

test('pipStyle keeps only the layers that are worn', () => {
  const idle = read('idle');
  const plain = names(pipStyle(idle, { accessories: [] }));
  assert.ok(!plain.some((n) => /^(acc_|stage_)/.test(n)));
  assert.ok(plain.includes('toes') && plain.includes('body'));

  const dressed = names(pipStyle(idle, { accessories: ['wizard_hat', 'rain_boots'] }));
  assert.deepEqual([...new Set(dressed.filter((n) => n.startsWith('acc_')))].sort(), ['acc_rain_boots', 'acc_wizard_hat']);
  assert.ok(!dressed.includes('toes'), 'toes stay inside the boots');
});

test('Pip always skates on ice skates', () => {
  for (const accessories of [[], ['shoes'], ['heels'], ['rain_boots'], ['skates']]) {
    const worn = names(pipStyle(read('skate'), { accessories })).filter((n) => n.startsWith('acc_'));
    assert.deepEqual([...new Set(worn)], ['acc_skates']);
  }
});

test('life stages add their detail, and a hat covers the tuft', () => {
  const idle = read('idle');
  assert.ok(names(pipStyle(idle, { accessories: [], stage: 'baby' })).includes('stage_baby'));
  assert.ok(!names(pipStyle(idle, { accessories: ['chef_hat'], stage: 'baby' })).includes('stage_baby'));
  assert.ok(names(pipStyle(idle, { accessories: ['chef_hat'], stage: 'elder' })).includes('stage_elder'));
  assert.ok(!names(pipStyle(idle, { accessories: [], stage: 'adult' })).some((n) => n.startsWith('stage_')));
});

test('every plumage recolours the outline, and eyes can be chosen apart', () => {
  const idle = read('idle');
  for (const color of PIGEON_COLORS.filter((c) => c !== 'grigio')) {
    const text = JSON.stringify(pipStyle(idle, { color, accessories: [] }));
    const outline = hexToUnit(PIP_COLORS[color]['#535C77']);
    assert.ok(text.includes(JSON.stringify([...outline, 1])), `${color} outline`);
  }
  for (const eyes of PIGEON_EYE_COLORS.filter((e) => e !== 'arancio')) {
    const text = JSON.stringify(pipStyle(idle, { color: 'nero', eyes, accessories: [] }));
    assert.ok(text.includes(JSON.stringify([...hexToUnit(PIP_EYES[eyes]), 1])), `${eyes} eyes`);
  }
});

test('accessories keep their own colours on every plumage', () => {
  const idle = read('idle');
  const crown = (color: string) => pipStyle(idle, { color, accessories: ['crown'] }).layers.find((l: Layer) => l.nm === 'acc_crown');
  assert.deepEqual(crown('rosa'), crown('grigio'));
});

test('parts go back exactly where they belong', () => {
  const base = read('turn');
  const style = { accessories: ['crown', 'pearls'], food: 'pizza' };
  const parts = pipPartNames(style).map((p) => readPart('turn', p)).filter((p): p is Layer[] => p !== null);
  assert.equal(parts.length, 2);
  const layers = (pipWithParts(base, parts) as Animation).layers;
  assert.deepEqual(layers.map((l) => l.z), layers.map((l) => l.z).sort((a, b) => a! - b!));
  const order = names(pipStyle(pipWithParts(base, parts), style));
  assert.ok(order.indexOf('acc_crown') < order.indexOf('body') && order.indexOf('acc_pearls') < order.indexOf('body'));
});

test('only the chosen food is served, panettone by default', () => {
  const foods = (food?: string) => {
    const parts = pipPartNames({ food }).map((p) => readPart('eat', p)).filter((p): p is Layer[] => p !== null);
    return new Set(names(pipStyle(pipWithParts(read('eat'), parts), { food, accessories: [] })).filter((n) => n.startsWith('food_')));
  };
  assert.deepEqual([...foods('pizza')], ['food_pizza']);
  assert.deepEqual([...foods()], ['food_panettone']);
});

test('only one accessory per zone is worn, the first of the list', () => {
  const json = { layers: ['acc_beanie', 'acc_party_hat', 'acc_monocle', 'acc_glasses', 'acc_scarf'].map((nm) => ({ nm, hd: true })) };
  const accessories = ['party_hat', 'beanie', 'scarf', 'glasses', 'monocle', 'nope'];
  assert.deepEqual(pipStyle(json, { accessories }).layers.map((l: { nm: string }) => l.nm), ['acc_party_hat', 'acc_glasses', 'acc_scarf']);
  assert.deepEqual(pipPartNames({ accessories }).filter((n) => /beanie|monocle|nope/.test(n)), []);
  for (const zone of Object.values(pigeonAccessoryZones())) assert.deepEqual(pipOutfit([...zone].reverse()), [zone[zone.length - 1]]);
});
