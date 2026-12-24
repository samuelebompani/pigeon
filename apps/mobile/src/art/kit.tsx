import React from 'react';
import { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

/** Colours of the app icon and its relatives. Artwork keeps them in light and dark mode. */
export const ART = {
  ink: '#4B5470', cream: '#FFF7EC', white: '#FFFFFF', pink: '#FFC9D6', pinkStrong: '#FF8FB0', mint: '#9ADCC4', mintDeep: '#5DBB9B',
  sky: '#8CC9F5', skySoft: '#CFE9FB', blue: '#5E9BE0', violet: '#A184D6', violetDeep: '#6D5BD0', orange: '#F59F36', yellow: '#FFD45C',
  coral: '#E3606E', red: '#DB4650', slate: '#8E99B4', slateSoft: '#C7CEDE', wood: '#C98A54', woodDark: '#8A5A3A', leaf: '#6DB57C', leafDeep: '#3F8F67',
} as const;

type Ink = {
  /** Fill. */
  f?: string;
  /** Stroke colour. */
  s?: string;
  /** Stroke width. */
  w?: number;
  /** Opacity. */
  o?: number;
};
const ink = ({ f, s, w = 2.4, o }: Ink) => ({
  fill: f ?? 'none', stroke: s, strokeWidth: s ? w : undefined, opacity: o, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
});

/** Short names, because the drawings below are long lists of shapes. */
export const P = ({ d, ...rest }: Ink & { d: string }) => <Path d={d} {...ink(rest)} />;
export const C = ({ x, y, r, ...rest }: Ink & { x: number; y: number; r: number }) => <Circle cx={x} cy={y} r={r} {...ink(rest)} />;
export const E = ({ x, y, rx, ry, ...rest }: Ink & { x: number; y: number; rx: number; ry: number }) => (
  <Ellipse cx={x} cy={y} rx={rx} ry={ry} {...ink(rest)} />
);
export const R = ({ x, y, w: width, h, r = 0, line, ...rest }: Omit<Ink, 'w'> & { x: number; y: number; w: number; h: number; r?: number; line?: number }) => (
  <Rect x={x} y={y} width={width} height={h} rx={r} {...ink({ ...rest, w: line })} />
);
export const At = ({ x = 0, y = 0, k = 1, a = 0, children }: { x?: number; y?: number; k?: number; a?: number; children: React.ReactNode }) => (
  <G transform={`translate(${x} ${y}) rotate(${a}) scale(${k})`}>{children}</G>
);

export const heart = 'M0 9C-14 0 -11 -11 -4.500 -10C-1.500 -9.500 0 -6.500 0 -5C0 -6.500 1.500 -9.500 4.500 -10C11 -11 14 0 0 9Z';
export const cloud = 'M-30 12C-40 12 -42 -2 -31 -4C-31 -16 -14 -20 -8 -11C-2 -20 16 -18 17 -6C28 -9 38 2 30 10C28 12 25 12 22 12Z';
export const feather = 'M-9 13C-14 0 -8 -13 9 -17C12 -4 7 9 -5 11Z';

export function Cloud({ x, y, k = 1, o = 1, color = ART.white }: { x: number; y: number; k?: number; o?: number; color?: string }) {
  return <At x={x} y={y} k={k}><P d={cloud} f={color} o={o} /></At>;
}

/** Four-pointed twinkle. */
export function Star({ x, y, r, color = '#FFF3C4', o = 1 }: { x: number; y: number; r: number; color?: string; o?: number }) {
  const q = r * 0.24;
  return <P d={`M${x} ${y - r}L${x + q} ${y - q}L${x + r} ${y}L${x + q} ${y + q}L${x} ${y + r}L${x - q} ${y + q}L${x - r} ${y}L${x - q} ${y - q}Z`} f={color} o={o} />;
}
