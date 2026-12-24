#!/usr/bin/env node
// Rebuilds the Pip animations from the originals in git: adds the hidden Pigeon 2 layers, then
// shrinks everything. Output: apps/mobile/assets/lottie and its copy in apps/mobile/public/lottie.
//
//   node scripts/art/optimise-lottie.mjs [--ref <git ref>] [--out <dir>] [name ...]
//
// The originals are the files of the commit in ORIGINAL_REF, so the script gives the same result
// after the optimised files have been committed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addAccessories } from './lib/accessories.mjs';
import { countNodes, evaluator, flatten, isKeyframed, pathFromFlat } from './lib/lottie-eval.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const NAMES = ['coo', 'dance', 'eat', 'flies-around', 'fly', 'happy', 'hop', 'idle', 'peck', 'read', 'sad', 'skate', 'sleep', 'turn', 'walk'];
export const ORIGINAL_REF = 'b234cc6799b78796aef52f4abb7b38607a5fc2de';

// Largest allowed error in Pip's own units. One unit is 2.3 px of the 512 px canvas, so 0.9 px
// when Pip is drawn 200 px wide: 0.25 stays well under one visible pixel.
const TOLERANCE = { key: 0.25, vertex: 0.22, percent: 0.6, degrees: 0.25, opacity: 1.5, gradient: 0.4 };
// "flies around" draws a small Pip on a 1200 px wide canvas, so its units are far smaller on screen.
const PER_FILE = { turn: 2.9, 'flies-around': 2.6 };
// In the turn the claws and the thin wing lines sweep past quickly: they can be coarser still.
const PER_LAYER = { turn: { toes: 1.7, wingLines: 1.7 } };
// Fast parts may also be off by this many frames in time (at 60 fps, 0.3 frames is 5 ms).
const TIME_SLACK = 0.3;

// Files above these limits keep only Pip; each accessory and food goes to its own part file, which
// the app loads only when it is worn or served.
const LIMIT = { bytes: 150 * 1024, nodes: 30000 };

const round = (v, digits = 1) => { const f = 10 ** digits; const r = Math.round(v * f) / f; return Object.is(r, -0) ? 0 : r; };

// --- Keyframes -----------------------------------------------------------------

/** Fits progress samples with a cubic y(u) = 3(1-u)^2 u a + 3(1-u) u^2 b + u^3 (x handles at 1/3 and 2/3). */
function fitEase(progress) {
  let aa = 0; let ab = 0; let bb = 0; let ya = 0; let yb = 0;
  const n = progress.length - 1;
  for (let j = 1; j < n; j += 1) {
    const u = j / n;
    const p = 3 * (1 - u) ** 2 * u;
    const q = 3 * (1 - u) * u * u;
    const y = progress[j] - u ** 3;
    aa += p * p; ab += p * q; bb += q * q; ya += p * y; yb += q * y;
  }
  const det = aa * bb - ab * ab;
  if (n < 3 || Math.abs(det) < 1e-9) return [1 / 3, 2 / 3];
  return [(ya * bb - yb * ab) / det, (yb * aa - ya * ab) / det];
}

function segment(samples, from, to, limits, slack) {
  const a = samples[from];
  const b = samples[to];
  const delta = b.map((v, d) => v - a[d]);
  // Dimensions count relative to their own tolerance, or large harmless ones would drive the easing.
  const len = delta.reduce((s, v, d) => s + (v / limits[d]) ** 2, 0);
  let ease = [0.333, 0.667];
  if (len > 0) {
    const progress = [];
    for (let t = from; t <= to; t += 1) {
      progress.push(samples[t].reduce((s, v, d) => s + ((v - a[d]) * delta[d]) / limits[d] ** 2, 0) / len);
    }
    ease = fitEase(progress).map((v) => round(Math.max(-3, Math.min(4, v)), 3));
  }
  for (let t = from + 1; t < to; t += 1) {
    const u = (t - from) / (to - from);
    const p = 3 * (1 - u) ** 2 * u * ease[0] + 3 * (1 - u) * u * u * ease[1] + u ** 3;
    for (let d = 0; d < a.length; d += 1) if (Math.abs(a[d] + delta[d] * p - samples[t][d]) > limits[d] + slack[t]) return null;
  }
  return ease;
}

/** Fewest keyframes (greedy, longest segment first) that keep every frame inside the limits. */
function fitKeys(samples, limits, timeSlack = TIME_SLACK) {
  const speed = (t) => {
    const a = samples[Math.max(0, t - 1)];
    const b = samples[Math.min(samples.length - 1, t + 1)];
    return a.reduce((m, v, d) => Math.max(m, Math.abs(b[d] - v)), 0) / 2;
  };
  const slack = samples.map((_, t) => timeSlack * speed(t));
  const keys = [{ f: 0 }];
  let from = 0;
  const end = samples.length - 1;
  while (from < end) {
    let good = from + 1;
    let ease = [0.333, 0.667];
    let step = 2;
    let bad = end + 1;
    while (from + step <= end) {
      const e = segment(samples, from, from + step, limits, slack);
      if (!e) { bad = from + step; break; }
      good = from + step; ease = e;
      if (good === end) break;
      step = Math.min(step * 2, end - from);
    }
    while (bad - good > 1) {
      const mid = (good + bad) >> 1;
      const e = segment(samples, from, mid, limits, slack);
      if (e) { good = mid; ease = e; } else bad = mid;
    }
    keys[keys.length - 1].ease = ease;
    keys.push({ f: good });
    from = good;
  }
  return keys;
}

function jumps(prop) {
  return prop.k.filter((k, j) => k.h === 1 || (j && prop.k[j - 1].t === k.t));
}

function shrinkProp(prop, { limits, digits, wrap, vertex, timeSlack }) {
  if (!isKeyframed(prop)) return null;
  const read = evaluator(prop);
  const start = Math.round(prop.k[0].t);
  const stop = Math.round(prop.k[prop.k.length - 1].t);
  const samples = [];
  for (let t = start; t <= stop; t += 1) samples.push(read(t));
  const lim = samples[0].map((_, d) => limits(d));
  const spread = samples[0].map((_, d) => Math.max(...samples.map((s) => s[d])) - Math.min(...samples.map((s) => s[d])));
  if (spread.every((v, d) => v <= lim[d] * 0.8)) return { static: samples[0] };
  if (jumps(prop).length) {
    // On/off switches: keep only the frames where the value changes.
    const keys = prop.k.filter((k, j) => !j || JSON.stringify(k.s) !== JSON.stringify(prop.k[j - 1].s) || !prop.k[j - 1].h);
    return { raw: keys.map((k) => ({ t: k.t, s: k.s, ...(k.h ? { h: 1 } : { o: k.o, i: k.i }) })) };
  }
  const keys = fitKeys(samples, lim, timeSlack);
  if (keys.length >= prop.k.length) {
    let own = prop.k.map((k) => flatten(k.s));
    if (vertex) own = vertex(own);
    const ease = (e) => ({ x: round([].concat(e.x)[0], 3), y: round([].concat(e.y)[0], 3) });
    return { keys: prop.k.map((k, j) => ({ t: k.t, s: wrap(own[j].map((v) => round(v, digits))), ...(k.o && j < prop.k.length - 1 ? { o: ease(k.o), i: ease(k.i) } : {}) })) };
  }
  let values = keys.map((k) => samples[k.f]);
  if (vertex) values = vertex(values);
  return {
    keys: keys.map((k, j) => ({
      t: start + k.f,
      s: wrap(values[j].map((v) => round(v, digits))),
      ...(k.ease ? { o: { x: 0.333, y: k.ease[0] }, i: { x: 0.667, y: k.ease[1] } } : {}),
    })),
  };
}

// --- Paths ---------------------------------------------------------------------

const curve = (p, u) => {
  const v = 1 - u;
  return [0, 1].map((d) => v ** 3 * p[0][d] + 3 * v * v * u * p[1][d] + 3 * v * u * u * p[2][d] + u ** 3 * p[3][d]);
};
const DENSITY = 7;

function outline(flat, closed) {
  const n = flat.length / 6;
  const point = (j) => [flat[j * 6], flat[j * 6 + 1]];
  const segments = [];
  for (let j = 0; j < (closed ? n : n - 1); j += 1) {
    const b = (j + 1) % n;
    const [ax, ay] = point(j);
    const [bx, by] = point(b);
    const p = [[ax, ay], [ax + flat[j * 6 + 4], ay + flat[j * 6 + 5]], [bx + flat[b * 6 + 2], by + flat[b * 6 + 3]], [bx, by]];
    segments.push(Array.from({ length: DENSITY }, (_, k) => curve(p, k / DENSITY)));
  }
  return { n, point, segments };
}

/** Best single cubic through the samples: free handles, chord-length parameters, a few refinements. */
function fitCubic(points) {
  const dist = [0];
  for (let j = 1; j < points.length; j += 1) dist.push(dist[j - 1] + Math.hypot(points[j][0] - points[j - 1][0], points[j][1] - points[j - 1][1]));
  const total = dist[dist.length - 1] || 1;
  let us = dist.map((d) => d / total);
  const a = points[0];
  const b = points[points.length - 1];
  let best = null;
  for (let round_ = 0; round_ < 5; round_ += 1) {
    let pp = 0; let pq = 0; let qq = 0; const yp = [0, 0]; const yq = [0, 0];
    us.forEach((u, j) => {
      const p = 3 * (1 - u) ** 2 * u; const q = 3 * (1 - u) * u * u;
      pp += p * p; pq += p * q; qq += q * q;
      for (let d = 0; d < 2; d += 1) {
        const y = points[j][d] - (1 - u) ** 3 * a[d] - u ** 3 * b[d];
        yp[d] += p * y; yq[d] += q * y;
      }
    });
    const det = pp * qq - pq * pq;
    const c = det < 1e-9
      ? [a, a, b, b]
      : [a, [0, 1].map((d) => (yp[d] * qq - yq[d] * pq) / det), [0, 1].map((d) => (yq[d] * pp - yp[d] * pq) / det), b];
    let error = 0;
    const next = us.map((u, j) => {
      let bu = u; let bd = Infinity;
      for (let k = -3; k <= 3; k += 1) {
        const w = Math.max(0, Math.min(1, u + k * 0.012));
        const [x, y] = curve(c, w);
        const d = Math.hypot(x - points[j][0], y - points[j][1]);
        if (d < bd) { bd = d; bu = w; }
      }
      error = Math.max(error, bd);
      return bu;
    });
    if (!best || error < best.error) best = { error, c };
    us = next; us[0] = 0; us[us.length - 1] = 1;
  }
  return best;
}

/** Removes path points, the same ones in every keyframe, while the drawn line stays inside the limit. */
function dropVertices(shapes, closed, limit) {
  const lines = shapes.map((flat) => outline(flat, closed));
  const n = lines[0].n;
  let kept = Array.from({ length: n }, (_, j) => j);
  const minimum = closed ? 3 : 2;
  const cache = new Map();
  const spanFit = (from, to) => {
    const id = `${from}-${to}`;
    if (!cache.has(id)) {
      const fits = [];
      for (const line of lines) {
        const points = [];
        for (let j = from; j !== to; j = (j + 1) % n) points.push(...line.segments[j]);
        points.push(line.point(to));
        const fit = fitCubic(points);
        fits.push(fit);
        if (fit.error > limit) break;
      }
      cache.set(id, { error: Math.max(...fits.map((f) => f.error)), fits });
    }
    return cache.get(id);
  };
  for (;;) {
    if (kept.length <= minimum) break;
    let best = null;
    for (let k = closed ? 0 : 1; k < (closed ? kept.length : kept.length - 1); k += 1) {
      const from = kept[(k - 1 + kept.length) % kept.length];
      const to = kept[(k + 1) % kept.length];
      const { error } = spanFit(from, to);
      if (error <= limit && (!best || error < best.error)) best = { k, error };
    }
    if (!best) break;
    kept.splice(best.k, 1);
  }
  if (kept.length === n) return shapes;
  return shapes.map((flat, s) => {
    const out = kept.map((j) => [flat[j * 6], flat[j * 6 + 1], 0, 0, 0, 0]);
    for (let k = 0; k < (closed ? kept.length : kept.length - 1); k += 1) {
      const next = (k + 1) % kept.length;
      const from = kept[k];
      const to = kept[next];
      if ((from + 1) % n === to) {
        out[k][4] = flat[from * 6 + 4]; out[k][5] = flat[from * 6 + 5];
        out[next][2] = flat[to * 6 + 2]; out[next][3] = flat[to * 6 + 3];
      } else {
        const { c } = spanFit(from, to).fits[s];
        out[k][4] = c[1][0] - c[0][0]; out[k][5] = c[1][1] - c[0][1];
        out[next][2] = c[2][0] - c[3][0]; out[next][3] = c[2][1] - c[3][1];
      }
    }
    return out.flat();
  });
}

function shrinkPath(ks, scale) {
  const source = isKeyframed(ks) ? ks.k[0].s[0] : ks.k;
  const closed = Boolean(source.c);
  const vertex = (values) => dropVertices(values, closed, TOLERANCE.vertex * scale);
  const wrap = (flat) => [pathFromFlat(flat, closed)];
  const limits = (d) => TOLERANCE.key * scale * (d % 6 < 2 ? 1 : 1.5);
  const result = shrinkProp(ks, { limits, digits: 1, wrap, vertex });
  if (result?.keys) return { a: 1, k: result.keys };
  if (result?.raw) return { a: 1, k: result.raw };
  const flat = vertex([result ? result.static : flatten(ks.k)])[0].map((v) => round(v, 1));
  return { k: wrap(flat)[0] };
}

// --- Shapes and layers -----------------------------------------------------------

function shrinkVector(prop, limit, digits, timeSlack) {
  const scalar = !isKeyframed(prop) && typeof prop.k === 'number';
  const result = shrinkProp(prop, { limits: () => limit, digits, timeSlack, wrap: (v) => v });
  if (result?.keys) return { a: 1, k: result.keys };
  if (result?.raw) return { a: 1, k: result.raw };
  const values = (result ? result.static : flatten(prop.k)).map((v) => round(v, digits));
  return { k: scalar || values.length === 1 ? values[0] : values };
}

const isDefault = (prop, values) => {
  if (!prop || Array.isArray(prop.k) && typeof prop.k[0] === 'object') return !prop;
  const k = [].concat(prop.k);
  return k.every((v, d) => v === values[Math.min(d, values.length - 1)]);
};

function shrinkTransform(tr, isLayer, scale) {
  // A layer transform moves everything below it, so its errors add up: keep those much tighter.
  const f = isLayer ? 0.25 : 1;
  const slack = isLayer ? 0.08 : undefined;
  const out = {};
  const o = tr.o ? shrinkVector(tr.o, TOLERANCE.opacity, 0) : null;
  const r = tr.r ? shrinkVector(tr.r, TOLERANCE.degrees * f, 2, slack) : null;
  const s = tr.s ? shrinkVector(tr.s, TOLERANCE.percent * f, 1, slack) : null;
  const p = tr.p ? shrinkVector(tr.p, TOLERANCE.key * scale * 0.6 * f, 2, slack) : null;
  const a = tr.a ? shrinkVector(tr.a, TOLERANCE.key * scale * 0.6 * f, 2, slack) : null;
  const turns = !isDefault(r, [0]) || !isDefault(s, [100]);
  const cancelled = !turns && a && p && JSON.stringify(a) === JSON.stringify(p);
  if (p && !cancelled && !isDefault(p, [0])) out.p = p;
  if (a && !cancelled && !isDefault(a, [0])) out.a = a;
  if (!isDefault(s, [100])) out.s = s;
  if (!isDefault(r, [0])) out.r = r;
  // Players accept a missing layer opacity; lottie-web needs it on group transforms.
  if (!isLayer || !isDefault(o, [100])) out.o = o ?? { k: 100 };
  return out;
}

const shrinkStops = (k) => k.map((v) => round(v, 3));

const invisible = (tr) => tr?.o && !isKeyframed(tr.o) && [].concat(tr.o.k)[0] === 0;
const paints = (items) => items.some((s) => ['fl', 'st', 'gf', 'gs', 'gr'].includes(s.ty));

function shrinkShapes(items, scale) {
  const out = [];
  for (const s of items) {
    if (s.hd) continue;
    const name = s.nm ? { nm: s.nm } : {};
    if (s.ty === 'gr') {
      if (invisible(s.it.find((x) => x.ty === 'tr')) || !paints(s.it)) continue;
      const it = shrinkShapes(s.it, scale);
      // A group that only wraps one group adds nothing.
      const inner = it.filter((x) => x.ty !== 'tr');
      const tr = it.find((x) => x.ty === 'tr');
      if (inner.length === 1 && inner[0].ty === 'gr' && Object.keys(tr).length === 2 && tr.o.k === 100) out.push(inner[0]);
      else out.push({ ty: 'gr', ...name, it });
    } else if (s.ty === 'sh') out.push({ ty: 'sh', ks: shrinkPath(s.ks, scale) });
    else if (s.ty === 'el') out.push({ ty: 'el', p: shrinkVector(s.p, TOLERANCE.key * scale, 1), s: shrinkVector(s.s, Math.min(0.5, TOLERANCE.key * scale * 1.4), 1) });
    else if (s.ty === 'fl') out.push({ ty: 'fl', ...name, c: shrinkVector(s.c, 0.004, 3), o: shrinkVector(s.o, 1, 0), ...(s.r === 2 ? { r: 2 } : {}) });
    else if (s.ty === 'st') out.push({ ty: 'st', ...name, c: shrinkVector(s.c, 0.004, 3), o: shrinkVector(s.o, 1, 0), w: shrinkVector(s.w, 0.1, 1), lc: s.lc, lj: s.lj, ...(s.ml && s.lj === 1 ? { ml: s.ml } : {}), ...(s.d ? { d: s.d } : {}) });
    else if (s.ty === 'gf') out.push(gradient(s, scale));
    else if (s.ty === 'tr') out.push({ ty: 'tr', ...shrinkTransform(s, false, scale) });
    else out.push(s);
  }
  return mergeGroups(out);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const GEOMETRY = ['sh', 'el'];

/** Neighbouring groups that repeat a path or a moving transform share it instead. */
function mergeGroups(items) {
  const merged = [];
  for (const g of items) {
    const prev = merged[merged.length - 1];
    if (g.ty === 'gr' && prev?.ty === 'gr' && !g.nm && !prev.nm) {
      const parts = (x) => ({ shape: x.it.filter((s) => GEOMETRY.includes(s.ty)), style: x.it.filter((s) => !GEOMETRY.includes(s.ty) && s.ty !== 'tr'), tr: x.it.find((s) => s.ty === 'tr') });
      const a = parts(prev);
      const b = parts(g);
      if (a.shape.length && same(a.shape, b.shape) && same(a.tr, b.tr) && ![...a.style, ...b.style].some((s) => s.ty === 'gr')) {
        merged[merged.length - 1] = { ty: 'gr', it: [...a.shape, ...a.style, ...b.style, a.tr] };
        continue;
      }
      if (same(a.tr, b.tr) && Object.values(a.tr).some((v) => v?.a) && !prev.shared) {
        const bare = (x) => ({ ty: 'gr', it: [...x.it.filter((s) => s.ty !== 'tr'), { ty: 'tr', o: { k: 100 } }] });
        merged[merged.length - 1] = { ty: 'gr', it: [bare(prev), bare(g), a.tr], shared: true };
        continue;
      }
      if (prev.shared && same(a.tr, b.tr)) {
        prev.it.splice(-1, 0, { ty: 'gr', it: [...g.it.filter((s) => s.ty !== 'tr'), { ty: 'tr', o: { k: 100 } }] });
        continue;
      }
    }
    merged.push(g);
  }
  merged.forEach((g) => delete g.shared);
  return merged;
}

function gradient(s, scale) {
  return {
    ty: 'gf', o: shrinkVector(s.o, 1, 0), ...(s.r === 2 ? { r: 2 } : {}), t: s.t,
    s: shrinkVector(s.s, TOLERANCE.gradient * scale, 1), e: shrinkVector(s.e, TOLERANCE.gradient * scale, 1),
    g: { p: s.g.p, k: { k: shrinkStops(s.g.k.k) } },
  };
}

function shrinkLayer(l, scale) {
  const out = { ty: l.ty, nm: l.nm, ind: l.ind };
  if (l.parent !== undefined) out.parent = l.parent;
  if (l.hd) out.hd = true;
  Object.assign(out, { ip: l.ip, op: l.op, st: l.st ?? 0, ks: shrinkTransform(l.ks, true, scale) });
  if (l.sr && l.sr !== 1) out.sr = l.sr;
  if (l.shapes) out.shapes = shrinkShapes(l.shapes, scale);
  return out;
}

export function optimise(name, original) {
  const scale = PER_FILE[name] ?? 1;
  const full = addAccessories(original);
  return { v: full.v, fr: full.fr, ip: full.ip, op: full.op, w: full.w, h: full.h, nm: full.nm, assets: [], layers: full.layers.map((l) => shrinkLayer(l, scale * (PER_LAYER[name]?.[l.nm] ?? 1))) };
}

export function original(name, ref = ORIGINAL_REF) {
  return JSON.parse(execFileSync('git', ['show', `${ref}:apps/mobile/assets/lottie/pip-${name}.json`], { cwd: ROOT, maxBuffer: 1 << 28 }));
}

/** { base, parts }: parts maps "acc_crown" to its layers, or is empty when the file is small enough. */
export function split(animation) {
  if (JSON.stringify(animation).length <= LIMIT.bytes && countNodes(animation) <= LIMIT.nodes) return { base: animation, parts: {} };
  const parts = {};
  // z keeps the drawing order, so a part can be put back exactly where it was.
  const layers = animation.layers.map((l, z) => ({ ...l, z }));
  const base = layers.filter((l) => {
    if (!/^(acc_|food_)/.test(l.nm)) return true;
    (parts[l.nm] ??= []).push(l);
    return false;
  });
  return { base: { ...animation, layers: base }, parts };
}

function main() {
  const args = process.argv.slice(2);
  const option = (flag) => { const j = args.indexOf(flag); return j < 0 ? undefined : args.splice(j, 2)[1]; };
  const ref = option('--ref');
  const out = option('--out');
  const names = args.length ? args : NAMES;
  const targets = out ? [resolve(out)] : ['assets', 'public'].map((d) => join(ROOT, 'apps/mobile', d, 'lottie'));
  targets.forEach((d) => names.forEach((n) => rmSync(join(d, 'parts', n), { recursive: true, force: true })));
  console.log('animation      KB before  after   nodes before   after   parts (largest KB / nodes)');
  const partIndex = {};
  const durations = {};
  for (const name of names) {
    const source = original(name, ref);
    const { base, parts } = split(optimise(name, source));
    const write = (path, value) => targets.forEach((d) => { mkdirSync(dirname(join(d, path)), { recursive: true }); writeFileSync(join(d, path), JSON.stringify(value)); });
    write(`pip-${name}.json`, base);
    Object.entries(parts).forEach(([part, layers]) => write(`parts/${name}/${part}.json`, layers));
    if (Object.keys(parts).length) partIndex[name] = Object.keys(parts).sort();
    durations[name] = Math.round(((base.op - base.ip) / base.fr) * 1000);
    const kb = (v) => Math.round(JSON.stringify(v).length / 1024);
    const list = Object.values(parts);
    console.log(
      name.padEnd(13), String(kb(source)).padStart(10), String(kb(base)).padStart(6), String(countNodes(source)).padStart(14), String(countNodes(base)).padStart(7),
      list.length ? `   ${list.length} (${Math.max(...list.map(kb))} / ${Math.max(...list.map(countNodes))})` : '',
    );
  }
  if (!out && names === NAMES) writeRegistry(partIndex, durations);
}

/** Metro only bundles static requires, so the part files need a generated list. */
function writeRegistry(index, durations) {
  const key = (name) => (/-/.test(name) ? `'${name}'` : name);
  const art = join(ROOT, 'apps/mobile/src/art');
  mkdirSync(art, { recursive: true });
  const lines = Object.entries(index).map(([name, parts]) => [
    `  ${key(name)}: {`,
    ...parts.map((part) => `    ${part}: () => require('../../assets/lottie/parts/${name}/${part}.json'),`),
    '  },',
  ].join('\n'));
  writeFileSync(join(art, 'pip-parts.ts'), `// Generated by scripts/art/optimise-lottie.mjs. Do not edit.
// Accessories and foods of the heavy animations, loaded only when worn or served. Native only.
export const PIP_PARTS: Record<string, Record<string, () => unknown>> = {
${lines.join('\n')}
};
`);
  writeFileSync(join(art, 'pip-meta.ts'), `// Generated by scripts/art/optimise-lottie.mjs. Do not edit.
/** Animations whose accessories live in part files. */
export const PIP_WITH_PARTS: readonly string[] = [${Object.keys(index).map((n) => `'${n}'`).join(', ')}];

/** Length of one loop at normal speed, in milliseconds. */
export const PIP_DURATION_MS: Record<string, number> = {
${Object.entries(durations).map(([name, ms]) => `  ${key(name)}: ${ms},`).join('\n')}
};
`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
