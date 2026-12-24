export type PartShape = {
  d: string; f?: string; fo?: number; s?: string; w?: number; so?: number; m?: number[];
  g?: { stops: Array<[number, string, number]> };
};
type Matrix = readonly number[];

const move = (m: Matrix | undefined, x: number, y: number): [number, number] =>
  (m ? [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] : [x, y]);

/** Points of a path that uses M, L, C, Z and circles written as two arcs, the only commands in pip-poses.json. */
export function pathPoints(d: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let [x, y] = [0, 0];
  for (const [, command, args] of d.matchAll(/([MLCaZ])([^MLCaZ]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    if (command === 'a') {
      const [rx, ry, , , , dx, dy] = n;
      points.push([x, y - ry], [x, y + ry], [x + dx, y + dy], [x + dx / 2 - rx, y], [x + dx / 2 + rx, y]);
      x += dx;
      y += dy;
    } else {
      for (let i = 0; i + 1 < n.length; i += 2) {
        [x, y] = [n[i], n[i + 1]];
        points.push([x, y]);
      }
    }
  }
  return points;
}

/** Square viewBox around some layers, with a little air. */
export function partBounds(layers: ReadonlyArray<{ shapes: readonly PartShape[]; matrix: Matrix }>): string {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { shapes, matrix } of layers) {
    for (const shape of shapes) {
      for (const [px, py] of pathPoints(shape.d)) {
        const [x, y] = move(matrix, ...move(shape.m, px, py));
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
      }
    }
  }
  if (!Number.isFinite(left)) return '0 0 512 512';
  const side = Math.max(right - left, bottom - top) * 1.12;
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  return [cx - side / 2, cy - side / 2, side, side].map((n) => Math.round(n * 10) / 10).join(' ');
}
