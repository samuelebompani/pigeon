import React from 'react';
import Svg from 'react-native-svg';
import type { DeliveryState } from '@pigeon/shared';
import { ART, At, C, E, P, R } from './kit';

export const PIGEON_ICONS = ['level', 'errand', 'diary', 'games', 'crumbs', 'postcards'] as const;
export type PigeonIconName = (typeof PIGEON_ICONS)[number];

export type PigeonIconProps = {
  name: PigeonIconName; size?: number;
  /** Lines. Pass the text colour of the theme. */
  color?: string;
  /** Soft fill behind the lines. */
  accent?: string;
};

/** 24 x 24 line icons with one soft fill, for buttons and headers. */
export function PigeonIcon({ name, size = 24, color = ART.ink, accent = ART.pink }: PigeonIconProps) {
  const s = color;
  const w = 1.8;
  const drawings: Record<PigeonIconName, React.ReactNode> = {
    level: (
      <>
        <P d="M12 2.500L14.900 8.300L21.300 9.200L16.700 13.700L17.800 20L12 17L6.200 20L7.300 13.700L2.700 9.200L9.100 8.300Z" f={accent} s={s} w={w} />
        <P d="M9.300 13.200L12 10.500L14.700 13.200" s={s} w={w} />
      </>
    ),
    errand: (
      <>
        <P d="M4 9H20V18.500C20 19.900 19.400 20.500 18 20.500H6C4.600 20.500 4 19.900 4 18.500Z" f={accent} s={s} w={w} />
        <P d="M4 9C4 13 8 14.500 12 14.500C16 14.500 20 13 20 9M8 9C8 5.500 9.500 3.500 12 3.500C14.500 3.500 16 5.500 16 9" s={s} w={w} />
        <P d="M10.200 14.500H13.800V16.800H10.200Z" f={s} s={s} w={1} />
      </>
    ),
    diary: (
      <>
        <P d="M6 3H18C19.100 3 19.500 3.600 19.500 4.500V19.500C19.500 20.500 19 21 18 21H6C5 21 4.500 20.500 4.500 19.500V4.500C4.500 3.600 5 3 6 3Z" f={accent} s={s} w={w} />
        <P d="M8 3V21" s={s} w={w} />
        <P d="M11 16.500C10.500 12 12.500 8.500 16.500 7.500C16.800 11.500 15.500 14.500 12 15M11 16.500L14 11" s={s} w={1.5} />
      </>
    ),
    games: (
      <>
        <P d="M7.500 7H16.500C19.500 7 21.500 11 21.500 15C21.500 18.500 18.500 19 17 16.800L15.800 15H8.200L7 16.800C5.500 19 2.500 18.500 2.500 15C2.500 11 4.500 7 7.500 7Z" f={accent} s={s} w={w} />
        <P d="M8.500 9.300V12.700M6.800 11H10.200M12 7V4.500" s={s} w={w} />
        <C x={15} y={12.200} r={1.1} f={s} /><C x={17.300} y={10} r={1.1} f={s} />
      </>
    ),
    crumbs: (
      <>
        <P d="M3.500 11.500C3.500 7 7.500 4.500 12 4.500C16.500 4.500 20.500 7 20.500 10.500C20.500 12.500 19 13.500 18 13.500V16.500H6V13.800C4.500 13.800 3.500 12.800 3.500 11.500Z" f={accent} s={s} w={w} />
        <P d="M9 8.500L10.500 11M13 7.800L14.500 10.300" s={s} w={1.6} />
        <C x={6} y={20} r={1.2} f={s} /><C x={11} y={20.500} r={1.4} f={s} /><C x={16.500} y={19.800} r={1.1} f={s} />
      </>
    ),
    postcards: (
      <>
        <R x={2.500} y={5} w={19} h={14} r={2.4} f={accent} s={s} line={w} />
        <P d="M12.500 8V16M5.500 9H9.500M5.500 12H9.500M5.500 15H8" s={s} w={1.5} />
        <R x={15} y={8} w={3.8} h={4.4} r={0.8} s={s} line={1.5} />
      </>
    ),
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24">{drawings[name]}</Svg>;
}

export type DeliveryGlyphProps = {
  state: DeliveryState; size?: number;
  /** Colour next to the time. */
  color?: string;
  /** Feathers that have been read. */
  readColor?: string;
  failedColor?: string;
};

const PLUME = 'M2.600 10.200C1.700 6.200 4.200 2.500 10.200 1.300C10.700 6 8.400 9.600 4.500 10';
const QUILL = 'M1 13L5.800 6.600';

/** An egg: waiting. One feather: sent. Two: delivered. Two full, coloured ones: read. */
export function DeliveryGlyph({ state, size = 14, color = '#64748B', readColor = '#0F9D8A', failedColor = '#BE2F49' }: DeliveryGlyphProps) {
  const width = size * (20 / 14);
  const one = (x: number, full: boolean, tint: string) => (
    <At x={x}>
      <P d={`${PLUME}Z`} f={full ? tint : 'none'} s={tint} w={1.4} />
      <P d={full ? 'M1 13L3 10.200' : QUILL} s={tint} w={1.4} />
    </At>
  );
  return (
    <Svg width={width} height={size} viewBox="0 0 20 14">
      {state === 'sending' ? <E x={14} y={7.400} rx={3.9} ry={5} s={color} w={1.4} /> : null}
      {state === 'failed' ? (
        <><C x={13} y={7} r={6} f={failedColor} /><P d="M13 3.800V7.600" s="#FFFFFF" w={1.7} /><C x={13} y={10.200} r={1} f="#FFFFFF" /></>
      ) : null}
      {state === 'sent' ? one(8.500, false, color) : null}
      {state === 'delivered' ? <>{one(1, false, color)}{one(8.500, false, color)}</> : null}
      {state === 'read' ? <>{one(1, true, readColor)}{one(8.500, true, readColor)}</> : null}
    </Svg>
  );
}

export type CarryKind = 'letter' | 'postcard' | 'crumb';

/** What Pip holds in its beak. 32 x 32. */
export function CarryItem({ kind, size = 26 }: { kind: CarryKind; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      {kind === 'crumb' ? (
        <>
          <P d="M9 15C8 9 14 6 18 8C24 7 27 13 24 17C24 23 17 25 14 22C10 23 7 19 9 15Z" f="#E8B66B" s={ART.ink} w={2.2} />
          <C x={14} y={14} r={1.3} f="#B97C2F" /><C x={19} y={17} r={1.3} f="#B97C2F" /><P d="M13 11C14.500 10 16 10 17 10.500" s="#FFE7BD" w={1.8} />
        </>
      ) : null}
      {kind === 'letter' ? (
        <At x={16} y={17} a={-8}>
          <R x={-13} y={-9} w={26} h={18} r={2} f="#FFF7EC" s={ART.ink} line={2.2} />
          <P d="M-12 -7.500L0 2L12 -7.500" s={ART.ink} w={2} />
          <C x={0} y={2} r={3.4} f={ART.coral} s={ART.ink} w={1.4} />
        </At>
      ) : null}
      {kind === 'postcard' ? (
        <At x={16} y={17} a={-8}>
          <R x={-13} y={-9} w={26} h={18} r={2} f="#8CC9F5" s={ART.ink} line={2.2} />
          <P d="M-12 7V3C-6 -2 -2 5 3 1C7 -2 10 0 12 2V7Z" f="#9ADCC4" />
          <C x={6} y={-4} r={2.6} f="#FFD45C" />
          <R x={-13} y={-9} w={26} h={18} r={2} s={ART.ink} line={2.2} />
        </At>
      ) : null}
    </Svg>
  );
}
