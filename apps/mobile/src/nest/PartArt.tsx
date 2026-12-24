import React, { memo, useMemo } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import poses from '../art/pip-poses.json';
import { partBounds, type PartShape } from './part-bounds';

type Layer = [name: string, drawing: number, matrix: number[]];
const POOL = poses.pool as unknown as PartShape[][];
const POSES = poses.poses as unknown as Record<string, Layer[]>;

/** From the side these read as something else (headphones: a spoon; glasses: a magnifier). The front view shows both halves. */
const FROM_THE_FRONT = new Set([
  'acc_headphones', 'acc_glasses', 'acc_sunglasses', 'acc_pilot_goggles', 'acc_scarf', 'acc_tie', 'acc_bow_tie', 'acc_medal', 'acc_pearls',
]);

/** One accessory ("acc_crown") or food ("food_pizza") on its own, cut out of the pigeon's own drawings. */
export const PartArt = memo(function PartArt({ part, size = 44 }: { part: string; size?: number }) {
  const found = useMemo(() => {
    const layers = (part.startsWith('food_') ? POSES.eat : FROM_THE_FRONT.has(part) ? POSES.front : POSES.idle).filter(([name]) => name === part);
    return { layers, box: partBounds(layers.map(([, drawing, matrix]) => ({ shapes: POOL[drawing], matrix }))) };
  }, [part]);
  if (found.layers.length === 0) return null;
  return (
    <Svg width={size} height={size} viewBox={found.box}>
      {found.layers.map(([, drawing, matrix], i) => (
        <G key={i} transform={matrix as never}>
          {POOL[drawing].map((shape, j) => (
            <Path
              key={j} d={shape.d} transform={shape.m as never} fill={shape.f ?? shape.g?.stops[0]?.[1] ?? 'none'} fillOpacity={shape.fo ?? 1}
              stroke={shape.s} strokeWidth={shape.w} strokeOpacity={shape.so ?? 1} strokeLinecap="round" strokeLinejoin="round"
            />
          ))}
        </G>
      ))}
    </Svg>
  );
});
