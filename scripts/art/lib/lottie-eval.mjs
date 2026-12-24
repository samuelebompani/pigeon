// Small helpers to read and evaluate Lottie properties the way the players do.

export function cubicBezier(x1, y1, x2, y2) {
  if (x1 === y1 && x2 === y2) return (u) => u;
  const at = (a, b, t) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  return (u) => {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i += 1) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < u) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

const first = (v) => (Array.isArray(v) ? v[0] : v);

export function isKeyframed(prop) {
  return Boolean(prop) && Array.isArray(prop.k) && typeof prop.k[0] === 'object' && prop.k[0] !== null && 't' in prop.k[0];
}

/** Paths and vectors both become a flat number list, so they can be fitted the same way. */
export function flatten(value) {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value) && value.length === 1 && value[0]?.v) return flatten(value[0]);
  if (Array.isArray(value)) return value.map(Number);
  const out = [];
  value.v.forEach((v, j) => out.push(v[0], v[1], value.i[j][0], value.i[j][1], value.o[j][0], value.o[j][1]));
  return out;
}

export function pathFromFlat(flat, closed) {
  const path = { i: [], o: [], v: [], c: closed };
  for (let j = 0; j < flat.length; j += 6) {
    path.v.push([flat[j], flat[j + 1]]);
    path.i.push([flat[j + 2], flat[j + 3]]);
    path.o.push([flat[j + 4], flat[j + 5]]);
  }
  return path;
}

/** Returns t => flat values for any property (path, vector or scalar). */
export function evaluator(prop) {
  if (!isKeyframed(prop)) {
    const value = flatten(prop.k);
    return () => value;
  }
  const keys = prop.k.map((k) => ({ t: k.t, h: k.h === 1, s: flatten(k.s), o: k.o, i: k.i }));
  const eases = keys.map((k) => (k.o && k.i ? cubicBezier(first(k.o.x), first(k.o.y), first(k.i.x), first(k.i.y)) : (u) => u));
  return (t) => {
    if (t <= keys[0].t) return keys[0].s;
    const last = keys[keys.length - 1];
    if (t >= last.t) return last.s;
    let j = 0;
    while (keys[j + 1].t <= t) j += 1;
    const a = keys[j];
    const b = keys[j + 1];
    if (a.h) return a.s;
    const p = eases[j]((t - a.t) / (b.t - a.t));
    return a.s.map((v, d) => v + (b.s[d] - v) * p);
  };
}

export function countNodes(value) {
  if (Array.isArray(value)) return 1 + value.reduce((sum, v) => sum + countNodes(v), 0);
  if (value && typeof value === 'object') return 1 + Object.values(value).reduce((sum, v) => sum + countNodes(v), 0);
  return 1;
}
