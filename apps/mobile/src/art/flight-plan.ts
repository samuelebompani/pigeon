export type Point = { x: number; y: number };
export type Pose = Point & { scale: number; rotate: number };
/** Where the bird is at t = 0..1. */
export type Curve = (t: number) => Pose;
type Edges = { minX: number; maxX: number; minY: number; maxY: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

export type FlightOptions = { scaleFrom: number; scaleTo: number; facing: 1 | -1; bend?: number; lift?: number };

/** A gentle S between two points, leaning into climbs and dives. */
export function flightCurve(from: Point, to: Point, edges: Edges, options: FlightOptions, random: () => number = Math.random): Curve {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const bend = options.bend ?? -0.26 + random() * 0.52;
  const lift = options.lift ?? -(0.04 + random() * 0.16) * Math.min(dist, 240);
  const c1 = { x: from.x + dx * 0.34 - dy * bend, y: from.y + dy * 0.34 + dx * bend + lift };
  const c2 = { x: from.x + dx * 0.66 + dy * bend * 0.55, y: from.y + dy * 0.66 - dx * bend * 0.55 + lift * 0.75 };
  const pad = 6;
  const left = Math.min(edges.minX, from.x, to.x) - pad;
  const right = Math.max(edges.maxX, from.x, to.x) + pad;
  const top = Math.min(edges.minY, from.y, to.y) - pad;
  const bottom = Math.max(edges.maxY, from.y, to.y) + pad;
  return (t) => {
    const e = easeInOut(t);
    const r = 1 - e;
    const along = (a: number, b: number, c: number, d: number) => r ** 3 * a + 3 * r ** 2 * e * b + 3 * r * e ** 2 * c + e ** 3 * d;
    const slope = (a: number, b: number, c: number, d: number) => 3 * r ** 2 * (b - a) + 6 * r * e * (c - b) + 3 * e ** 2 * (d - c);
    const vx = slope(from.x, c1.x, c2.x, to.x);
    const vy = slope(from.y, c1.y, c2.y, to.y);
    const lean = clamp(Math.atan2(vy, Math.max(24, Math.abs(vx))) * (90 / Math.PI), -14, 14);
    return {
      x: clamp(along(from.x, c1.x, c2.x, to.x), left, right),
      y: clamp(along(from.y, c1.y, c2.y, to.y), top, bottom),
      scale: options.scaleFrom + (options.scaleTo - options.scaleFrom) * e,
      // Level at take-off and landing.
      rotate: lean * Math.min(1, t * 8, (1 - t) * 8) * options.facing,
    };
  };
}

/** Along the ground, with a small bob. */
export function walkCurve(from: Point, toX: number, facing: 1 | -1): Curve {
  return (t) => ({
    x: from.x + (toX - from.x) * t,
    y: from.y - Math.abs(Math.sin(t * Math.PI * 2)) * 1.3,
    scale: 1,
    rotate: Math.sin(t * Math.PI) * 1.4 * facing,
  });
}

/**
 * One axis of a curve as an Animated.timing target and easing. The easing carries the whole path, and the native
 * driver samples it only once. It is a share of (target - start), so equal ends are nudged a hair apart.
 */
export function easingFor(from: Pose, curve: Curve, axis: keyof Pose): { toValue: number; easing: (t: number) => number } {
  const start = from[axis];
  const end = curve(1)[axis];
  const toValue = Math.abs(end - start) < 0.01 ? start + 0.01 : end;
  return { toValue, easing: (t) => (t >= 1 ? 1 : (curve(t)[axis] - start) / (toValue - start)) };
}
