#!/usr/bin/env node
// Freezes one frame of each animation into plain paths for PipPoster, so the still pigeon in lists
// and stickers is the same drawing as the animated one. Also adds the hand-drawn front pose.
//   node scripts/art/bake-poses.mjs   ->  apps/mobile/src/art/pip-poses.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRONT_ACCESSORIES } from './lib/front-accessories.mjs';
import { countNodes, evaluator, pathFromFlat } from './lib/lottie-eval.mjs';
import { optimise, original } from './optimise-lottie.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** The most telling frame of each animation. */
const FRAMES = {
  idle: 0, walk: 5, peck: 47, coo: 66, fly: 0, turn: 51, hop: 36, sleep: 112,
  happy: 18, dance: 30, read: 72, sad: 62, skate: 27, eat: 57,
};

const num = (v) => { const r = Math.round(v * 10) / 10; return Object.is(r, -0) ? 0 : r; };
const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const IDENTITY = [1, 0, 0, 1, 0, 0];

function matrixAt(tr, t) {
  const read = (key, fallback) => (tr?.[key] ? evaluator(tr[key])(t) : fallback);
  const [px, py] = read('p', [0, 0]);
  const [ax, ay] = read('a', [0, 0]);
  const [sx, sy = sx] = read('s', [100, 100]);
  const r = (read('r', [0])[0] * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  const m = [(c * sx) / 100, (s * sx) / 100, (-s * sy) / 100, (c * sy) / 100, 0, 0];
  m[4] = px - (m[0] * ax + m[2] * ay);
  m[5] = py - (m[1] * ax + m[3] * ay);
  return m;
}
const isIdentity = (m) => m.every((v, j) => Math.abs(v - IDENTITY[j]) < 1e-4);

function pathData(path) {
  const { v, i, o, c } = path;
  let d = `M${num(v[0][0])} ${num(v[0][1])}`;
  const count = c ? v.length : v.length - 1;
  for (let j = 0; j < count; j += 1) {
    const k = (j + 1) % v.length;
    const straight = [...o[j], ...i[k]].every((x) => Math.abs(x) < 0.05);
    if (straight) { if (!(c && k === 0)) d += `L${num(v[k][0])} ${num(v[k][1])}`; }
    else d += `C${[v[j][0] + o[j][0], v[j][1] + o[j][1], v[k][0] + i[k][0], v[k][1] + i[k][1], v[k][0], v[k][1]].map(num).join(' ')}`;
  }
  return d + (c ? 'Z' : '');
}
function ellipseData([x, y], [w, h]) {
  const [rx, ry] = [w / 2, h / 2];
  return `M${num(x - rx)} ${num(y)}a${num(rx)} ${num(ry)} 0 1 0 ${num(w)} 0a${num(rx)} ${num(ry)} 0 1 0 ${num(-w)} 0Z`;
}

/** Shapes from back to front: { d, f?, fo?, s?, w?, so?, g? }. Transforms of groups are kept as `m`. */
function shapesAt(items, t, opacity = 1) {
  const tr = items.find((s) => s.ty === 'tr');
  const own = tr ? opacity * (evaluator(tr.o)(t)[0] / 100) : opacity;
  if (own < 0.02) return [];
  const m = tr ? matrixAt(tr, t) : IDENTITY;
  const out = [];
  const ds = items.flatMap((s) => {
    if (s.ty === 'sh') return [pathData(pathFromFlat(evaluator(s.ks)(t), (Array.isArray(s.ks.k) ? s.ks.k[0].s[0] : s.ks.k).c))];
    if (s.ty === 'el') { const size = evaluator(s.s)(t); return size[0] > 0.2 && size[1] > 0.2 ? [ellipseData(evaluator(s.p)(t), size)] : []; }
    return [];
  });
  const at = (p) => evaluator(p)(t);
  // Lottie lists the top item first; SVG draws the last one on top.
  for (const s of [...items].reverse()) {
    if (s.ty === 'gr') out.push(...shapesAt(s.it, t, own));
    if (!ds.length) continue;
    const d = ds.join('');
    const alpha = s.o ? num((at(s.o)[0] / 100) * own * 10) / 10 : own;
    const faint = alpha < 0.995 ? Math.round(alpha * 100) / 100 : undefined;
    if (s.ty === 'fl') out.push({ d, f: hex(at(s.c)), fo: faint });
    if (s.ty === 'st') out.push({ d, s: hex(at(s.c)), w: num(at(s.w)[0]), so: faint });
    if (s.ty === 'gf') {
      const k = s.g.k.k; const n = s.g.p; const [x1, y1] = at(s.s).map(num); const [x2, y2] = at(s.e).map(num);
      const stops = Array.from({ length: n }, (_, j) => [k[j * 4], hex(k.slice(j * 4 + 1, j * 4 + 4)), k[n * 4 + j * 2 + 1] ?? 1]);
      out.push({ d, g: { r: s.t === 2 ? 1 : 0, p: [x1, y1, x2, y2], stops }, fo: faint });
    }
  }
  // An outline right after a fill of the same path is one element, not two.
  const merged = [];
  for (const s of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.d === s.d && !prev.s && !prev.m && s.s && !s.f && !s.g && prev.fo === s.so) Object.assign(prev, { s: s.s, w: s.w, so: s.so });
    else merged.push(s);
  }
  return isIdentity(m) ? merged : merged.map((s) => ({ ...s, m: (s.m ? multiply(m, s.m) : m).map((v, j) => Number(v.toFixed(j < 4 ? 3 : 1))) }));
}

const pool = [];
const poolIndex = new Map();
function pooled(shapes) {
  const key = JSON.stringify(shapes);
  if (!poolIndex.has(key)) { poolIndex.set(key, pool.length); pool.push(shapes); }
  return poolIndex.get(key);
}

/** [layer name, index in the pool, matrix], back to front. */
function bake(name, frame) {
  const animation = optimise(name, original(name));
  const byInd = new Map(animation.layers.map((l) => [l.ind, l]));
  const world = (l) => { const own = matrixAt(l.ks, frame); return l.parent ? multiply(world(byInd.get(l.parent)), own) : own; };
  const layers = [];
  for (const l of [...animation.layers].reverse()) {
    if (l.ty !== 4 || frame < l.ip || frame >= l.op) continue;
    const opacity = l.ks.o ? evaluator(l.ks.o)(frame)[0] / 100 : 1;
    const shapes = opacity < 0.02 ? [] : shapesAt(l.shapes, frame, opacity);
    if (shapes.length) layers.push([l.nm, pooled(shapes), world(l).map((v, j) => Number(v.toFixed(j < 4 ? 3 : 1)))]);
  }
  return layers;
}

// --- Front pose --------------------------------------------------------------------
// The face of the app icon with a full body. Colours written "A>B" are recoloured like A and look
// like B on the original plumage.
const LINE = '#535C77>#4B5470';
const IRIS = '#EE9C3C>#F59F36';
const BODY = 'M256 62C330 62 368 112 366 178C365 214 352 236 358 268C364 302 404 328 404 378C404 422 364 440 256 440C148 440 108 422 108 378C108 328 148 302 154 268C160 236 147 214 146 178C144 112 182 62 256 62Z';
const mirror = (d) => d.replace(/([-\d.]+) ([-\d.]+)/g, (_, x, y) => `${num(512 - x)} ${y}`);
const both = (draw) => [draw((d) => d, 0), draw(mirror, 1)].flat();
const circle = (x, y, r) => ellipseData([x, y], [r * 2, r * 2]);

function frontLayers() {
  const legs = both((f) => [
    { d: f('M214 466L190 479M214 466L215 484M214 466L238 479'), s: '#E0737D>#E3606E', w: 10 },
  ]);
  const shins = both((f) => [{ d: f('M214 436L214 468'), s: '#E0737D>#E3606E', w: 13 }]);
  const body = [
    { d: BODY, g: { r: 0, p: [256, 62, 256, 440], stops: [[0, '#7F8AA8', 1], [0.35, '#8E99B4', 1], [0.66, '#A3AEC6', 1], [1, '#C7CEDE', 1]] } },
    { d: BODY, g: { r: 0, p: [256, 214, 262, 334], stops: [[0, '#6FC2A2', 0], [0.32, '#6FC2A2', 0.8], [0.64, '#A184D6', 0.66], [1, '#A184D6', 0]] } },
  ];
  const wings = both((f) => [
    { d: f('M137 303C180 318 192 384 150 425C120 415 108 400 108 378C108 346 118 325 137 303Z'), f: '#949EB8' },
    { d: f('M137 303C180 318 192 384 150 425'), s: LINE, w: 9 },
    { d: f('M122 350C134 360 148 360 160 350M118 384C130 394 144 394 158 383'), s: LINE, w: 8 },
  ]);
  // Last, so it closes the wings as well.
  wings.push({ d: BODY, s: LINE, w: 11 });
  const eye = (x) => [
    { d: circle(x, 172, 48), f: '#A3AEC6' }, { d: circle(x, 172, 40.5), f: IRIS },
    { d: circle(x, 172.5, 32.5), f: '#1B1D2B' }, { d: circle(x + 12, 159, 12.4), f: '#FFFFFF' }, { d: circle(x - 12, 186, 5.8), f: '#FFFFFF' },
  ];
  const cheek = (x) => ({
    d: circle(0, 0, 32), m: [1, 0, 0, 0.7, x, 228],
    g: { r: 1, p: [0, 0, 32, 0], stops: [[0, '#FF8FB0', 0.95], [0.55, '#FF8FB0', 0.6], [1, '#FF8FB0', 0]] },
  });
  const face = [
    { d: 'M215 88C240 78 272 78 297 88', s: '#FFFFFF', w: 9, so: 0.28 },
    cheek(187), cheek(325), ...eye(197.5), ...eye(314.5),
    { d: 'M239 203C241 219 250 235 256 240C262 235 271 219 273 203C267 198 245 198 239 203Z', f: '#45414D', s: '#2E2B34', w: 3.4 },
    { d: 'M256 202C250 192 234 192 233.500 203C233.500 211 248 212 256 205C264 212 278.500 211 278.500 203C278 192 262 192 256 202Z', f: '#F6F1E8' },
  ];
  const shadow = [{ d: circle(0, 0, 120), m: [1, 0, 0, 0.14, 256, 480], g: { r: 1, p: [0, 0, 120, 0], stops: [[0, '#2B3350', 0.22], [0.6, '#2B3350', 0.08], [1, '#2B3350', 0]] } }];
  return { shadow, shins, legs, body, wings, face };
}

/** Back to front: what is worn on the feet goes under the body, bags over the wing, the neck over the strap. */
const FRONT_ORDER = [
  ['shoes', 'skates', 'heels', 'rain_boots'], ['mail_bag', 'purse', 'tote'], ['scarf', 'bow_tie', 'tie', 'pearls', 'medal'],
  ['glasses', 'sunglasses', 'monocle', 'pilot_goggles'],
  ['headphones', 'flower', 'crown', 'santa_hat', 'baseball_cap', 'beanie', 'party_hat', 'chef_hat', 'wizard_hat', 'astronaut_helmet'],
];

function bakeFront() {
  const scale = 0.8;
  const root = [scale, 0, 0, scale, 256 * (1 - scale), 492 * (1 - scale)].map((v) => Number(v.toFixed(3)));
  const drawn = frontLayers();
  const add = (nm, shapes) => [nm, pooled(shapes), root];
  const wear = (names) => names.map((nm) => add(`acc_${nm}`, FRONT_ACCESSORIES[`acc_${nm}`]));
  const [feet, bags, neck, face, head] = FRONT_ORDER;
  return [
    add('shadow', drawn.shadow), add('legs', drawn.shins), add('toes', drawn.legs), ...wear(feet),
    add('body', drawn.body), add('wings', drawn.wings), ...wear(bags), ...wear(neck), add('face', drawn.face),
    ...['stage_elder', 'stage_young', 'stage_baby'].map((nm) => add(nm, FRONT_ACCESSORIES[nm])), ...wear(face), ...wear(head),
  ];
}

const poses = {};
for (const [name, frame] of Object.entries(FRAMES)) poses[name] = bake(name, frame);
poses.front = bakeFront();
const file = join(ROOT, 'apps/mobile/src/art/pip-poses.json');
mkdirSync(dirname(file), { recursive: true });
const text = JSON.stringify({ pool, poses });
writeFileSync(file, text);
console.log(`${Object.keys(poses).length} poses, ${pool.length} drawings, ${Math.round(text.length / 1024)} KB, ${countNodes({ pool, poses })} nodes`);
