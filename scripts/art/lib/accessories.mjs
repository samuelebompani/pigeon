// Adds the Pigeon 2 accessories and life-stage details to a Pip animation as hidden layers.
// Everything is drawn in Pip's own coordinates (the idle side view) and follows the parts that
// are already animated: the crown gives the head position, the glasses give the eyes, the pearls
// give the neck, the shoes and legs give the feet.
import { evaluator, isKeyframed, pathFromFlat } from './lottie-eval.mjs';

const hex = (h) => [1, 3, 5].map((i) => +(parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).concat(1);

/** Absolute M/L/C/Q/Z path data to a Lottie path. */
export function svgPath(d) {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+/g);
  const path = { i: [], o: [], v: [], c: false };
  let cmd = '';
  let k = 0;
  const num = () => Number(tokens[k++]);
  const point = (x, y) => { path.v.push([x, y]); path.i.push([0, 0]); path.o.push([0, 0]); };
  while (k < tokens.length) {
    if (/[MLCQZ]/.test(tokens[k])) cmd = tokens[k++];
    const n = path.v.length;
    const from = path.v[n - 1];
    if (cmd === 'Z') {
      path.c = true;
      const start = path.v[0];
      if (n > 1 && Math.hypot(from[0] - start[0], from[1] - start[1]) < 0.01) {
        path.i[0] = path.i[n - 1];
        path.v.pop(); path.i.pop(); path.o.pop();
      }
    } else if (cmd === 'M' || cmd === 'L') point(num(), num());
    else {
      let c1; let c2; let to;
      if (cmd === 'C') { c1 = [num(), num()]; c2 = [num(), num()]; to = [num(), num()]; }
      else {
        const q = [num(), num()]; to = [num(), num()];
        c1 = [from[0] + (2 / 3) * (q[0] - from[0]), from[1] + (2 / 3) * (q[1] - from[1])];
        c2 = [to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1])];
      }
      path.o[n - 1] = [c1[0] - from[0], c1[1] - from[1]];
      point(...to);
      path.i[n] = [c2[0] - to[0], c2[1] - to[1]];
    }
  }
  return path;
}

const still = (k) => ({ k });
const LINEAR = { o: { x: 0, y: 0 }, i: { x: 1, y: 1 } };

/** Keyframes fn(t) at the given times, or a static value when nothing moves. */
function track(times, fn, wrap = (v) => v) {
  const values = times.map(fn);
  const same = values.every((v) => JSON.stringify(v) === JSON.stringify(values[0]));
  if (same) return still(values[0]);
  return { a: 1, k: values.map((v, j) => ({ t: times[j], s: wrap(v), ...LINEAR })) };
}
const trackPath = (times, fn) => track(times, fn, (v) => [v]);

/** group(shape(s), style, transform): style = { fill, stroke, w, op } */
function group(shapes, { fill, stroke, w = 2, op = 100, sop = 100 }, tr = {}) {
  const it = [].concat(shapes);
  if (stroke) it.push({ ty: 'st', c: still(hex(stroke)), o: still(sop), w: still(w), lc: 2, lj: 2 });
  if (fill) it.push({ ty: 'fl', c: still(hex(fill)), o: still(op) });
  // lottie-web needs an opacity on every group transform.
  it.push({ ty: 'tr', o: still(100), ...tr });
  return { ty: 'gr', it };
}
const sh = (d) => ({ ty: 'sh', ks: still(typeof d === 'string' ? svgPath(d) : d) });
const el = (x, y, w, h = w) => ({ ty: 'el', p: still([x, y]), s: still([w, h]) });

const INK = '#4B5470';

// Drawn upright and centred on x = 131, the crown of Pip's head in the side view. First = on top.
const HEAD_X = 131;
const HATS = {
  party_hat: () => [
    group(el(131, 0, 13), { fill: '#FFD45C', stroke: '#A8741A', w: 2 }),
    group(sh('M110 39 Q131 46.5 152 39'), { stroke: '#FFD45C', w: 4 }),
    group(sh('M110 39 Q131 46.5 152 39'), { stroke: '#A8741A', w: 7.6 }),
    group([el(125, 21, 4.6), el(137.5, 27, 5), el(130.5, 11.5, 3.6)], { fill: '#FFFFFF' }),
    group(sh('M114.6 27.6 Q131 34 146.4 25 L148.7 30.6 Q131 39.5 112.3 33.2 Z'), { fill: '#7CD6BE' }),
    group(sh('M131 2 L152 39 Q131 47 110 39 Z'), { fill: '#FF8FB0', stroke: '#A63E66', w: 2.2 }),
  ],
  chef_hat: () => [
    group([sh('M120 26 L121.5 32.5'), sh('M131 25.5 L131 34'), sh('M142 26 L140.5 32.5')], { stroke: '#C9CFDF', w: 1.8 }),
    group(sh('M110.5 32 Q131 38.5 151.5 32 L150.5 43 Q131 50 111.5 43 Z'), { fill: '#FFFFFF', stroke: '#8D93A8', w: 2.2 }),
    group(sh('M107 16 Q109 9 116 8.5'), { stroke: '#FFFFFF', w: 2.6 }),
    group(sh('M112 35 C98 34 94 15 108 11 C109 -3 126 -7 132 1 C141 -6 156 0 154 12 C168 16 163 34 150 35 Q131 41 112 35 Z'), { fill: '#F5F3EE', stroke: '#8D93A8', w: 2.2 }),
  ],
  wizard_hat: ({ lean }) => [
    group(sh('M126 33.5 L136 33.5 L136 41.5 L126 41.5 Z'), { stroke: '#FFD45C', w: 2.2 }),
    group(sh('M111.5 36 Q131 42.5 150.5 36'), { stroke: '#39B7A0', w: 6.5 }),
    group([sh(star(125, 22, 4.6)), sh(star(137, 12, 3.4))], { fill: '#FFD45C' }),
    group(el(139.5, 27, 2.6), { fill: '#FFF0B8' }),
    group(lean((k) => `M110.5 37 C${117} 24 ${123} 8 ${127 - 6 * k} -3 C${125 - 8 * k} -9 ${120 - 13 * k} -10 ${116 - 15 * k} -6 C${122 - 10 * k} -15 ${134 - 4 * k} -16 ${138} -8 C142 4 147 22 151.5 37 Q131 44 110.5 37 Z`), { fill: '#7B5FD0', stroke: '#443184', w: 2.4 }),
    group(sh('M94 40 C100 34 162 34 168 40 C164 50 98 50 94 40 Z'), { fill: '#6A4FC0', stroke: '#443184', w: 2.4 }),
  ],
};

// Tall hats are drawn a little smaller, so they stay on the canvas when Pip jumps.
const HAT_SCALE = { party_hat: [90, 86, 100], chef_hat: [90, 82, 100], wizard_hat: [88, 78, 100] };

function star(cx, cy, r) {
  let d = '';
  for (let i = 0; i < 10; i += 1) {
    const a = (-90 + i * 36) * (Math.PI / 180);
    const q = i % 2 ? r * 0.48 : r;
    d += `${i ? 'L' : 'M'}${(cx + q * Math.cos(a)).toFixed(2)} ${(cy + q * Math.sin(a)).toFixed(2)} `;
  }
  return `${d}Z`;
}

function baseLayer(like, nm, shapes, ks = {}) {
  return { nm, ty: 4, parent: like.parent, hd: true, ks, ip: like.ip, op: like.op, st: like.st ?? 0, shapes };
}

/** Centre of the head over time, read from the band of the crown (always visible, also when Pip turns). */
function headTracker(crown) {
  const band = crown.shapes.find((g) => g.it[0].ty === 'sh' && g.it.some((s) => s.ty === 'st') && g.it.some((s) => s.ty === 'fl')).it[0].ks;
  const jewels = crown.shapes.filter((g) => g.it[0].ty === 'el' && !g.it.some((s) => s.ty === 'st')).map((g) => g.it[0].p);
  const read = at(band);
  const middle = (t) => {
    const points = pathFromFlat(read(t), true).v.map(([x]) => x);
    return (Math.min(...points) + Math.max(...points)) / 2;
  };
  const base = middle(0);
  return { moving: [band, ...jewels], head: (t) => HEAD_X + middle(t) - base };
}

const at = (prop) => {
  const read = evaluator(prop);
  return (t) => read(t);
};
const keyTimes = (props) => {
  const times = new Set();
  props.forEach((p) => isKeyframed(p) && p.k.forEach((k) => times.add(k.t)));
  return times.size ? [...times].sort((a, b) => a - b) : [0];
};
const r1 = (v) => Math.round(v * 100) / 100;

export function addAccessories(animation) {
  const out = [];
  const layers = animation.layers;
  let nextInd = Math.max(...layers.map((l) => l.ind ?? 0)) + 1;
  const push = (layer) => out.push({ ...layer, ind: nextInd++ });

  layers.forEach((layer, index) => {
    const near = (nm) => layers.find((l) => l.nm === nm && l.parent === layer.parent && l.ip === layer.ip);
    if (layer.nm === 'acc_santa_hat') {
      const crown = near('acc_crown');
      const glasses = near('acc_glasses');
      const { moving, head } = headTracker(crown);
      const eyeA = at(glasses.shapes[1].it[0].p);
      const times = keyTimes([...moving, glasses.shapes[1].it[0].p]);
      const shift = (t) => r1(head(t) - HEAD_X);
      // 1 when Pip looks right, -1 when Pip looks left.
      const yaw = (t) => Math.max(-1, Math.min(1, (eyeA(t)[0] - head(t)) / 11));
      const follow = {
        a: still([HEAD_X, 41, 0]),
        p: track(times, (t) => [r1(HEAD_X + shift(t)), 41, 0]),
        r: track(times, (t) => r1(-5 * yaw(t)), (v) => [v]),
      };
      const lean = (fn) => ({ ty: 'sh', ks: trackPath(times, (t) => svgPath(fn(r1(yaw(t))))) });

      push(baseLayer(layer, 'acc_astronaut_helmet', [
        group(sh('M104 42 C109 32 118 27 128 26'), { stroke: '#FFFFFF', w: 4.4, sop: 85 }),
        group(el(101, 51, 4.6), { fill: '#FFFFFF', op: 85 }),
        group(sh('M106 95 Q131 105 156 95'), { stroke: '#FF9D7A', w: 3 }),
        group(sh('M103 90 Q131 101 159 90 L157 100 Q131 111 105 100 Z'), { fill: '#F4F6FB', stroke: INK, w: 2.4 }),
        group(el(131, 59, 82), { stroke: '#F4F6FB', w: 3 }),
        group(el(131, 59, 82), { fill: '#A9DDFB', op: 13, stroke: INK, w: 7 }),
        group(sh('M131 17 L131 7'), { stroke: INK, w: 3 }),
        group(el(131, 4, 7.4), { fill: '#FF8FB0', stroke: INK, w: 2 }),
      ], { a: still([HEAD_X, 59, 0]), p: track(times, (t) => [r1(HEAD_X + shift(t)), 59, 0]) }));
      for (const [name, draw] of Object.entries(HATS)) push(baseLayer(layer, `acc_${name}`, draw({ lean }), { ...follow, s: still(HAT_SCALE[name]) }));

      // Life-stage details: a tuft for chicks, a cowlick for youngsters, bushy brows for elders.
      stageLayers.set(layer, { times, follow, glasses, layer });
    }

    if (layer.nm === 'acc_sunglasses') {
      const glasses = near('acc_glasses');
      const [far, main] = glasses.shapes;
      push(baseLayer(layer, 'acc_pilot_goggles', goggles(layers, layer, near, far, main)));
      push(baseLayer(layer, 'acc_monocle', monocle(main, headTracker(near('acc_crown')))));
    }
    if (layer.nm === 'acc_tie') push(baseLayer(layer, 'acc_medal', medal(near('acc_pearls'))));
    if (layer.nm === 'acc_shoes') push(baseLayer(layer, 'acc_rain_boots', boots(layers, index), layer.ks));

    out.push(layer);
    if (layer.nm === 'acc_glasses') {
      const santa = layers.slice(0, index).reverse().find((l) => l.nm === 'acc_santa_hat');
      const s = stageLayers.get(santa);
      for (const [name, shapes, ks] of stages(s)) push(baseLayer(santa, name, shapes, ks));
    }
  });
  stageLayers.clear();
  return { ...animation, layers: out };
}
const stageLayers = new Map();

function lens(g, k, style, extra = 0) {
  const e = g.it[0];
  const tr = g.it.find((s) => s.ty === 'tr');
  const times = keyTimes([e.p, e.s]);
  const s = at(e.s);
  const size = track(times, (t) => { const [w, h] = s(t); return [r1(w * k + extra), r1(h * k + extra)]; });
  return group({ ty: 'el', p: e.p, s: size }, style, tr.o ? { o: tr.o } : {});
}

function monocle(main, { moving, head }) {
  const e = main.it[0];
  const o = main.it.find((s) => s.ty === 'tr').o;
  const times = keyTimes([e.p, e.s]);
  const chain = { ty: 'sh', ks: trackPath(keyTimes([e.p, e.s, ...moving]), (t) => {
    const [cx, cy] = at(e.p)(t);
    const w = at(e.s)(t)[0] / 24;
    // From the side it hangs back along the neck; from the front it falls straight down over the chest.
    const back = Math.max(0, Math.min(1, (cx - head(t) + 9) / 16));
    const x = r1(cx + (4 - 12 * back) * w); const y = r1(cy + 11.5 - 1.5 * back);
    return svgPath(`M${x} ${y} C${r1(x + 1 - 4 * back)} ${r1(y + 9)} ${r1(x + 1 - 14 * back)} ${r1(y + 10)} ${r1(x + 6 - 21 * back)} ${r1(y + 24)}`);
  }) };
  const glare = { ty: 'sh', ks: trackPath(times, (t) => {
    const [x, y] = at(e.p)(t); const w = at(e.s)(t)[0] / 24;
    return svgPath(`M${r1(x - 7.5 * w)} ${y - 2} Q${r1(x - 6 * w)} ${y - 8} ${r1(x)} ${y - 8.6}`);
  }) };
  const tr = o ? { o } : {};
  return [
    group(glare, { stroke: '#FFFFFF', w: 2, sop: 80 }, tr),
    lens(main, 1.04, { stroke: '#F2BE45', w: 2.6 }),
    lens(main, 1.04, { stroke: '#8A5D12', w: 5.4, fill: '#DDF1FF', op: 14 }),
    group(chain, { stroke: '#F2BE45', w: 1.5 }, tr),
    group(chain, { stroke: '#8A5D12', w: 3.2 }, tr),
  ];
}

function goggles(layers, layer, near, far, main) {
  const { head } = headTracker(near('acc_crown'));
  const lenses = [far, main].map((g) => ({
    p: at(g.it[0].p), s: at(g.it[0].s), o: at(g.it.find((x) => x.ty === 'tr').o ?? { k: 100 }), g,
  }));
  const times = keyTimes(lenses.flatMap(({ g }) => [g.it[0].p, g.it[0].s, g.it.find((x) => x.ty === 'tr').o]));
  // The strap goes from the back of the head to the outer edge of the lenses, on both sides.
  const straps = [-1, 1].map((dir) => ({ ty: 'sh', ks: trackPath(times, (t) => {
    const x = head(t);
    const edges = lenses.filter((l) => l.o(t)[0] > 50 && l.s(t)[0] > 4).map((l) => l.p(t)[0] + dir * (l.s(t)[0] / 2 + 1));
    const edge = dir > 0 ? Math.max(...edges) : Math.min(...edges);
    const back = x + dir * 21;
    const from = dir * (back - edge) > 0 ? back : edge - dir * 6;
    const bend = Math.min(4, Math.abs(edge - from) / 6);
    return svgPath(`M${r1(from)} ${r1(60 - bend)} Q${r1((from + edge) / 2)} ${60.5} ${r1(edge)} 60`);
  }) }));
  const side = (g) => [
    glint(g),
    lens(g, 0.98, { stroke: '#F2BE45', w: 2.4 }),
    lens(g, 1.0, { stroke: '#6E3F1D', w: 7.6, fill: '#9BE0F5', op: 26 }),
  ];
  return [
    ...side(far), ...side(main),
    group(straps, { stroke: '#A9683A', w: 5 }),
    group(straps, { stroke: '#6E3F1D', w: 8.6 }),
  ];
}

function glint(g) {
  const e = g.it[0];
  const o = g.it.find((s) => s.ty === 'tr').o;
  const times = keyTimes([e.p, e.s]);
  const p = at(e.p);
  const s = at(e.s);
  return group({ ty: 'sh', ks: trackPath(times, (t) => {
    const [x, y] = p(t); const w = s(t)[0] / 24;
    return svgPath(`M${r1(x - 7 * w)} ${y - 1} Q${r1(x - 6 * w)} ${y - 7} ${r1(x)} ${y - 7.8}`);
  }) }, { stroke: '#FFFFFF', w: 2.2, sop: 75 }, o ? { o } : {});
}

function medal(pearls) {
  const beads = pearls.shapes.filter((g) => g.it.some((s) => s.ty === 'st')).map((g) => g.it[0].p);
  const reads = beads.map(at);
  const times = keyTimes(beads);
  const pendant = reads[0];
  const line = reads.slice(1);
  const band = { ty: 'sh', ks: trackPath(times, (t) => {
    const pts = line.map((f) => f(t));
    const v = pts.map(([x, y]) => [r1(x), r1(y)]);
    // Smooth tangents, so few points already read as a soft ribbon.
    const tan = v.map((_, j) => { const a = v[Math.max(0, j - 1)]; const b = v[Math.min(v.length - 1, j + 1)]; return [r1((b[0] - a[0]) / 6), r1((b[1] - a[1]) / 6)]; });
    return { v, i: tan.map(([x, y]) => [-x, -y]), o: tan, c: false };
  }) };
  const straps = { ty: 'sh', ks: trackPath(times, (t) => {
    const [x, y] = pendant(t);
    const near = line.map((f) => f(t)).sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y)).slice(0, 2).sort((a, b) => a[0] - b[0]);
    return svgPath(`M${r1(near[0][0] - 1.5)} ${r1(near[0][1])} L${r1(x)} ${r1(y + 6)} L${r1(near[1][0] + 0.5)} ${r1(near[1][1])}`);
  }) };
  const hang = { p: track(times, (t) => { const [x, y] = pendant(t); return [r1(x), r1(y + 12)]; }) };
  return [
    group(sh(star(0, 0.3, 5.4)), { fill: '#FFF3C4' }, hang),
    group(el(0, 0, 18.5), { fill: '#F6BE3B', stroke: '#8A5D12', w: 2.2 }, hang),
    group(straps, { stroke: '#4C8FDC', w: 4 }),
    group(straps, { stroke: '#27518A', w: 7 }),
    group(band, { stroke: '#4C8FDC', w: 4 }),
    group(band, { stroke: '#27518A', w: 7 }),
  ];
}

function boots(layers, index) {
  const shoe = layers[index];
  const lace = shoe.shapes[0].it[0].ks;
  const upper = shoe.shapes[shoe.shapes.length - 1];
  const o = upper.it.find((s) => s.ty === 'tr').o;
  const tr = o ? { o } : {};
  let foot;
  let times = [0];
  if (isKeyframed(lace)) {
    const leg = layers.slice(index).find((l) => l.nm === 'leg').shapes[0].it[0].ks;
    const read = at(leg);
    const laces = at(lace);
    times = keyTimes([lace, leg]);
    foot = (t) => {
      const l = read(t); const c = laces(t);
      return { x: l[12], y: l[13] + 3.4, dx: (c[6] - c[0]) * 1.35, dy: (c[7] - c[1]) * 0.9 };
    };
  } else {
    const dx = lace.k.v[0][0] - 104.4;
    foot = () => ({ x: 98.8 + dx, y: 169.4, dx: 7.8, dy: 0.6 });
  }
  const path = (fn) => ({ ty: 'sh', ks: trackPath(times, (t) => { const f = foot(t); return svgPath(fn(f)); }) });
  const boot = path((f) => `M${r1(f.x - 0.3)} ${r1(f.y - 12)} L${r1(f.x)} ${r1(f.y)} L${r1(f.x + f.dx)} ${r1(f.y + f.dy)}`);
  const sole = path((f) => `M${r1(f.x - 3.6)} ${r1(f.y + 4.2)} L${r1(f.x + f.dx + 3)} ${r1(f.y + f.dy + 4.2)}`);
  const cuff = path((f) => `M${r1(f.x - 4.2)} ${r1(f.y - 13)} L${r1(f.x + 3.8)} ${r1(f.y - 13)}`);
  const shine = path((f) => `M${r1(f.x - 1.9)} ${r1(f.y - 8)} L${r1(f.x - 1.7)} ${r1(f.y - 2.5)}`);
  return [
    group(shine, { stroke: '#FFF3B8', w: 1.8 }, tr),
    group(cuff, { stroke: '#FFE07A', w: 3 }, tr),
    group(cuff, { stroke: '#8F6410', w: 5.8 }, tr),
    group(sole, { stroke: '#8F6410', w: 2.6 }, tr),
    group(boot, { stroke: '#FFC93D', w: 8.4 }, tr),
    group(boot, { stroke: '#8F6410', w: 12 }, tr),
  ];
}

function stages({ times, follow, glasses }) {
  const brow = (g) => {
    const e = g.it[0];
    const o = g.it.find((s) => s.ty === 'tr').o;
    const p = at(e.p); const s = at(e.s);
    const ks = trackPath(keyTimes([e.p, e.s]), (t) => {
      const [x, y] = p(t); const w = s(t)[0] / 24;
      return svgPath(`M${r1(x - 10 * w)} ${y - 12} Q${r1(x - 1 * w)} ${y - 19} ${r1(x + 9 * w)} ${y - 13}`);
    });
    const tr = o ? { o } : {};
    return [group({ ty: 'sh', ks }, { stroke: '#FFFFFF', w: 4.2 }, tr), group({ ty: 'sh', ks }, { stroke: '#A9AFC2', w: 6.6 }, tr)];
  };
  const tuft = 'M124 41 C116 40 111 33 113 27 C118 26 123 29 126 33 C123 26 125 18 131 15 C137 18 139 26 136 33 C139 29 144 26 149 27 C151 33 146 40 138 41 Z';
  const lick = 'M126 40 C122 33 114 31 108 33 C113 25 126 26 132 37 Z';
  return [
    ['stage_baby', [group(sh('M131 21 C130 26 130 30 131 35'), { stroke: '#FFFFFF', w: 1.8, sop: 45 }), group(sh(tuft), { fill: '#A3AEC6', stroke: '#55607E', w: 2.4 })], follow],
    ['stage_young', [group(sh(lick), { fill: '#A3AEC6', stroke: '#55607E', w: 2.2 })], follow],
    ['stage_elder', [...brow(glasses.shapes[0]), ...brow(glasses.shapes[1])], {}],
  ];
}
