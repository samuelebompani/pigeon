import React, { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { At, C, cloud, E, feather, heart, P, R } from './kit';

const TILE = 260;

/** Line drawings that never cross the edge of the tile, so it repeats without seams. */
function Motifs({ s }: { s: string }) {
  const w = 1.7;
  return (
    <>
      <At x={38} y={36} a={16} k={1.05}><P d={feather} s={s} w={w} /><P d="M-14 21L4 -10" s={s} w={w} /></At>
      <At x={112} y={30} a={-10}><R x={-17} y={-11} w={34} h={23} r={3} s={s} line={w} /><P d="M-16 -9L0 3L16 -9" s={s} w={w} /></At>
      <At x={186} y={38} k={0.62}><P d={cloud} s={s} w={w / 0.62} /></At>
      <At x={238} y={70} a={12}><E x={0} y={0} rx={9} ry={12} s={s} w={w} /><C x={-2} y={-3} r={1.2} f={s} /><C x={3} y={3} r={1.2} f={s} /></At>
      <At x={74} y={86} a={-20}><P d="M0 10V-8M0 0L-8 -8M0 0L8 -8" s={s} w={w} /></At><At x={96} y={102} a={-8} k={0.9}><P d="M0 10V-8M0 0L-8 -8M0 0L8 -8" s={s} w={w} /></At>
      <At x={156} y={98}><P d="M-22 12C-14 14 -10 6 -4 4C-4 -8 2 -13 9 -11C14 -10 16 -6 16 -3L23 0L16 2C15 12 8 17 -4 16C-12 17 -18 16 -22 12Z" s={s} w={w} /><C x={10} y={-4} r={1.5} f={s} /><P d="M-6 8C-2 12 4 11 6 6" s={s} w={w} /></At>
      <At x={28} y={130} a={-14} k={1.1}><P d={heart} s={s} w={w} /></At>
      <At x={98} y={158}><P d="M-17 2C-17 -8 -8 -12 0 -12C8 -12 17 -8 17 2C17 6 13 7 11 7V12H-11V7C-13 7 -17 6 -17 2ZM-5 -5L-3 1M3 -6L5 0" s={s} w={w} /></At>
      <At x={214} y={138} a={20}><P d="M-10 0C-10 10 -4 15 0 17C4 15 10 10 10 0ZM-13 0C-13 -8 -7 -11 0 -11C7 -11 13 -8 13 0ZM0 -11C0 -14 2 -15 3 -16" s={s} w={w} /></At>
      <At x={42} y={198}><P d="M-20 0C-18 14 -8 17 0 17C8 17 18 14 20 0C10 6 -10 6 -20 0ZM-12 7C-4 12 4 8 12 9" s={s} w={w} /><E x={-6} y={-3} rx={6} ry={8} s={s} w={w} /><E x={6} y={-3} rx={6} ry={8} s={s} w={w} /></At>
      <At x={152} y={196} a={-12} k={0.95}><P d={feather} s={s} w={w} /><P d="M-14 21L4 -10" s={s} w={w} /></At>
      <At x={218} y={210} a={-6}><P d="M-15 -7H15V8H-15ZM-15 -2C-11 -2 -11 3 -15 3M15 -2C11 -2 11 3 15 3M6 -7V8" s={s} w={w} /></At>
      <At x={104} y={232} k={0.55}><P d={cloud} s={s} w={w / 0.55} /></At>
      {[[66, 54], [140, 62], [206, 98], [122, 128], [58, 160], [180, 164], [92, 200], [186, 242], [26, 84], [244, 176], [30, 240]].map(([x, y]) => <C key={x} x={x} y={y} r={1.8} f={s} />)}
    </>
  );
}

export type ChatWallpaperProps = {
  dark?: boolean;
  /** Default: the page colours of the theme. */
  background?: string;
  line?: string;
};

/** Quiet pigeon doodles behind the messages. Fills its parent. */
export const ChatWallpaper = memo(function ChatWallpaper({
  dark = false, background = dark ? '#0C1720' : '#F2F5F9', line = dark ? '#172B38' : '#DEE6EF',
}: ChatWallpaperProps) {
  const id = `paper${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%">
        <Defs><Pattern id={id} patternUnits="userSpaceOnUse" x={0} y={0} width={TILE} height={TILE}><Motifs s={line} /></Pattern></Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
});
