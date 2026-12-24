import React, { memo, useId } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { isPlumageLayer, pipLayerVisible, pipOutfit, pipPalette, type PigeonLifeStage, type PigeonStyle } from '@pigeon/shared';
import poses from '../art/pip-poses.json';
import { stageTransform, type PipAnimation } from './pip-types';

type Gradient = { r: number; p: number[]; stops: Array<[number, string, number]> };
type Shape = { d: string; f?: string; fo?: number; s?: string; w?: number; so?: number; g?: Gradient; m?: number[] };
type Layer = [name: string, drawing: number, matrix: number[]];

// Written by scripts/art/bake-poses.mjs: [layer, drawing, position], back to front.
const POOL = poses.pool as unknown as Shape[][];
const POSES = poses.poses as unknown as Record<string, Layer[]>;

/** One pose per sticker, plus 'front': the face of the app icon with its body. */
export type PipPose = PipAnimation | 'front';

export type PipPosterProps = {
  pose?: PipPose;
  style?: Partial<PigeonStyle> | null;
  stage?: PigeonLifeStage | null;
  size?: number;
  /** 'bust' zooms on the head, for small round pictures. */
  crop?: 'full' | 'bust';
  /** Look to the left. */
  flip?: boolean;
  /** Read by screen readers. Without it the picture is decoration. */
  label?: string;
  containerStyle?: StyleProp<ViewStyle>;
};

const BUST: Record<string, string> = { front: '112 58 288 288' };

/** "A>B": recoloured like A, and drawn as B on the original plumage. */
function ink(color: string, palette: Record<string, string> | null): string {
  const [key, own] = color.split('>');
  return palette?.[key] ?? own ?? key;
}

function drawLayer([name, drawing, matrix]: Layer, index: number, palette: Record<string, string> | null, idPrefix: string) {
  const colors = isPlumageLayer(name) ? palette : null;
  return (
    <G key={index} transform={matrix as never}>
      {POOL[drawing].map((shape, j) => {
        const id = `${idPrefix}-${index}-${j}`;
        const { g } = shape;
        const stops = g?.stops.map(([offset, color, opacity], k) => (
          <Stop key={k} offset={offset} stopColor={ink(color, colors)} stopOpacity={opacity} />
        ));
        const fill = g ? `url(#${id})` : shape.f ? ink(shape.f, colors) : 'none';
        return (
          <React.Fragment key={j}>
            {g ? (
              <Defs>
                {g.r ? (
                  <RadialGradient
                    id={id} gradientUnits="userSpaceOnUse"
                    cx={g.p[0]} cy={g.p[1]} fx={g.p[0]} fy={g.p[1]} r={Math.max(0.1, Math.hypot(g.p[2] - g.p[0], g.p[3] - g.p[1]))}
                  >
                    {stops}
                  </RadialGradient>
                ) : (
                  <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={g.p[0]} y1={g.p[1]} x2={g.p[2]} y2={g.p[3]}>{stops}</LinearGradient>
                )}
              </Defs>
            ) : null}
            <Path
              d={shape.d}
              transform={shape.m as never}
              fill={fill}
              fillOpacity={shape.fo ?? 1}
              stroke={shape.s ? ink(shape.s, colors) : undefined}
              strokeWidth={shape.w}
              strokeOpacity={shape.so ?? 1}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </React.Fragment>
        );
      })}
    </G>
  );
}

function sameLook(a: PipPosterProps, b: PipPosterProps): boolean {
  const keys = ['pose', 'stage', 'size', 'crop', 'flip', 'label', 'containerStyle'] as const;
  return keys.every((k) => a[k] === b[k]) && (a.style === b.style || JSON.stringify(a.style) === JSON.stringify(b.style));
}

/** A still, fully dressed Pip. Light enough for long lists. */
export const PipPoster = memo(function PipPoster({
  pose = 'idle', style, stage, size = 160, crop = 'full', flip = false, label, containerStyle,
}: PipPosterProps) {
  const idPrefix = `pip${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const known = pose === 'flies-around' ? 'fly' : pose in POSES ? pose : 'idle';
  const palette = pipPalette(style?.color ?? 'grigio', style?.eyes);
  const look = { food: style?.food || 'panettone', accessories: pipOutfit(style?.accessories ?? []), stage };
  const layers = POSES[known].filter(([name]) => pipLayerVisible(name, look, known === 'skate') ?? true);
  return (
    <View
      style={[{ width: size, height: size }, containerStyle]}
      pointerEvents="none"
      accessible={Boolean(label)}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    >
      <View style={{ width: size, height: size, transform: [...(crop === 'full' ? stageTransform(stage, size) ?? [] : []), { scaleX: flip ? -1 : 1 }] }}>
        <Svg width={size} height={size} viewBox={crop === 'bust' ? BUST[known] ?? '216 88 232 232' : '0 0 512 512'}>
          {layers.map((layer, index) => drawLayer(layer, index, palette, idPrefix))}
        </Svg>
      </View>
    </View>
  );
}, sameLook);
