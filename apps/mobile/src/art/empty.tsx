import React, { memo } from 'react';
import { View } from 'react-native';
import Svg from 'react-native-svg';
import type { PigeonStyle } from '@pigeon/shared';
import { PipPoster, type PipPose } from '../components/PipPoster';
import { ART, At, C, Cloud, E, feather, heart, P, R, Star } from './kit';

export const EMPTY_KINDS = ['chats', 'results', 'offline', 'nest', 'error'] as const;
export type EmptyKind = (typeof EMPTY_KINDS)[number];

const INK = ART.ink;
type Scene = { back: () => React.ReactNode; front?: () => React.ReactNode; pip?: { pose: PipPose; x: number; y: number; size: number; flip?: boolean } };

const Bubble = ({ x, y, w, h, f, right = false }: { x: number; y: number; w: number; h: number; f: string; right?: boolean }) => (
  <P
    d={right
      ? `M${x + 10} ${y}H${x + w - 10}Q${x + w} ${y} ${x + w} ${y + 10}V${y + h + 8}L${x + w - 13} ${y + h}H${x + 10}Q${x} ${y + h} ${x} ${y + h - 10}V${y + 10}Q${x} ${y} ${x + 10} ${y}Z`
      : `M${x + 10} ${y}H${x + w - 10}Q${x + w} ${y} ${x + w} ${y + 10}V${y + h - 10}Q${x + w} ${y + h} ${x + w - 10} ${y + h}H${x + 13}L${x} ${y + h + 8}V${y + 10}Q${x} ${y} ${x + 10} ${y}Z`}
    f={f} s={INK}
  />
);

// 240 x 180. Behind them a soft blob of one colour of the icon, so they sit on light and dark screens.
const blob = 'M38 96C28 52 66 14 118 16C176 12 220 44 214 94C210 140 172 158 120 158C70 160 44 136 38 96Z';
const SCENES: Record<EmptyKind, Scene> = {
  chats: {
    pip: { pose: 'front', x: 66, y: 48, size: 112 },
    back: () => (
      <>
        <P d={blob} f={ART.pink} /><Cloud x={56} y={44} k={0.55} /><Cloud x={196} y={116} k={0.5} />
        <Bubble x={24} y={62} w={58} h={34} f="#FFFFFF" /><P d="M36 74H68M36 84H58" s={ART.slate} w={3.4} />
        <Bubble x={158} y={30} w={58} h={38} f={ART.mint} right /><At x={187} y={50} k={1.15}><P d={heart} f={ART.coral} s={INK} w={1.6} /></At>
      </>
    ),
    front: () => <><At x={196} y={142} a={24} k={0.8}><P d={feather} f={ART.sky} s={INK} /><P d="M-13 19L4 -10" s={INK} w={2} /></At></>,
  },
  results: {
    pip: { pose: 'peck', x: 14, y: 34, size: 124 },
    back: () => (
      <>
        <P d={blob} f={ART.skySoft} /><E x={118} y={150} rx={84} ry={8} f={ART.sky} o={0.55} />
        <P d="M182 50C182 40 198 40 198 50C198 57 190 57 190 65" s={INK} w={5} /><C x={190} y={75} r={3} f={INK} />
        <P d="M54 38C54 31 65 31 65 38C65 43 59.500 43 59.500 48" s={ART.blue} w={3.6} /><C x={59.500} y={55} r={2.2} f={ART.blue} />
      </>
    ),
    front: () => (
      <>
        <P d="M193 130L212 152" s={INK} w={12} /><P d="M193 130L212 152" s={ART.wood} w={6.500} />
        <C x={176} y={112} r={25} f="#FFFFFF" o={0.38} /><C x={176} y={112} r={25} s={INK} w={8.500} /><C x={176} y={112} r={25} s={ART.yellow} w={4} />
        <P d="M161 107C163 100 169 96 175 95.500" s="#FFFFFF" w={3.4} />
      </>
    ),
  },
  offline: {
    pip: { pose: 'sad', x: 34, y: 34, size: 124 },
    back: () => (
      <>
        <P d={blob} f="#D7DDF0" />
        <P d="M150 156V60" s={INK} w={7.500} /><P d="M150 156V60" s={ART.wood} w={3} /><P d="M196 156V68" s={INK} w={7.500} /><P d="M196 156V68" s={ART.wood} w={3} />
        <P d="M138 72H162M184 78H208" s={INK} w={4.500} />
        <P d="M0 50C50 60 100 64 140 71M206 78C216 80 228 80 240 76" s={INK} w={2.4} />
        <P d="M160 72C168 82 170 92 167 104M186 78C180 86 178 94 181 102" s={INK} w={2.4} />
        <P d="M162 108L170 112M178 107L186 104" s={INK} w={2.4} />
        <Star x={174} y={92} r={9} color={ART.yellow} />
      </>
    ),
    front: () => <E x={118} y={157} rx={92} ry={3} f={INK} o={0.12} />,
  },
  nest: {
    back: () => (
      <>
        <P d={blob} f={ART.mint} /><Cloud x={66} y={48} k={0.6} /><Cloud x={184} y={62} k={0.5} />
        <P d="M10 146C60 132 90 146 130 138C170 132 200 140 232 128" s={INK} w={13} /><P d="M10 146C60 132 90 146 130 138C170 132 200 140 232 128" s={ART.wood} w={8} />
        <P d="M196 134C206 120 220 118 230 108" s={INK} w={8} /><P d="M196 134C206 120 220 118 230 108" s={ART.wood} w={4} />
        <P d="M226 108C214 100 214 88 222 82C232 88 234 100 226 108ZM206 124C194 124 186 116 188 108C198 106 206 114 206 124ZM34 138C26 126 30 116 40 112C46 122 44 132 34 138Z" f={ART.leaf} s={INK} w={2} />
        <E x={120} y={102} rx={54} ry={14} f={ART.woodDark} s={INK} />
        <P d="M106 118C97 92 107 62 120 62C133 62 143 92 134 118Z" f={ART.cream} s={INK} />
        <C x={113} y={82} r={2.6} f={ART.slateSoft} /><C x={125} y={76} r={2} f={ART.slateSoft} /><C x={127} y={90} r={2.8} f={ART.slateSoft} />
      </>
    ),
    front: () => (
      <>
        <P d="M66 102C68 132 92 142 120 142C148 142 172 132 174 102C160 114 80 114 66 102Z" f="#D79A5B" s={INK} />
        <P d="M72 112C90 122 110 118 124 128M88 134C104 122 130 126 166 112M80 124C100 130 140 134 160 124M110 116C130 112 150 118 168 106" s={ART.woodDark} w={2.4} />
        <P d="M64 104L52 98M70 116L58 122M172 116L186 122M174 104L190 96M96 138L88 148" s={INK} w={4.500} /><P d="M64 104L52 98M70 116L58 122M172 116L186 122M174 104L190 96M96 138L88 148" s="#D79A5B" w={2} />
        <At x={168} y={92} a={30} k={0.7}><P d={feather} f={ART.sky} s={INK} w={3} /><P d="M-13 19L4 -10" s={INK} w={2.4} /></At>
      </>
    ),
  },
  error: {
    pip: { pose: 'front', x: 58, y: 28, size: 126 },
    back: () => (
      <>
        <P d={blob} f="#FFE1B8" />
        <P d="M34 78C46 66 40 58 52 52M206 72C194 64 200 54 188 48" s={ART.coral} w={4} />
        <Star x={60} y={34} r={9} color={ART.orange} /><Star x={182} y={28} r={7} color={ART.coral} /><Star x={204} y={104} r={8} color={ART.orange} />
      </>
    ),
    front: () => (
      <>
        <At x={186} y={140} a={-14}><P d="M-22 -14H20C23 -14 24 -13 24 -10V10C24 13 23 14 20 14H-22C-25 14 -26 13 -26 10V-10C-26 -13 -25 -14 -22 -14Z" f="#FFFFFF" s={INK} /><P d="M-25 -12L-1 5L23 -12" s={INK} /><P d="M-2 -14L4 -7L-3 -1L3 6L-1 14" s="#FFE1B8" w={4.500} /><P d="M-5 -14L1 -7L-6 -1L0 6L-4 14M1 -14L7 -7L0 -1L6 6L2 14" s={INK} w={1.8} /></At>
        <At x={48} y={142} a={-30} k={0.75}><P d={feather} f={ART.sky} s={INK} w={3} /></At>
        <At x={78} y={156} a={70} k={0.55}><P d={feather} f={ART.pinkStrong} s={INK} w={3.6} /></At>
      </>
    ),
  },
};

export type EmptyArtProps = {
  kind: EmptyKind;
  /** Width; the height is three quarters of it. */
  size?: number;
  /** Dress the pigeon like the person's own. */
  style?: Partial<PigeonStyle> | null;
};

/** Pictures for screens with nothing to show. Decoration: the text next to them says what happened. */
export const EmptyArt = memo(function EmptyArt({ kind, size = 220, style }: EmptyArtProps) {
  const { back, front, pip } = SCENES[kind];
  const k = size / 240;
  const layer = { position: 'absolute', left: 0, top: 0 } as const;
  return (
    <View style={{ width: size, height: size * 0.75 }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size * 0.75} viewBox="0 0 240 180" style={layer}>{back()}</Svg>
      {pip ? <PipPoster pose={pip.pose} style={style} size={pip.size * k} flip={pip.flip} containerStyle={{ position: 'absolute', left: pip.x * k, top: pip.y * k }} /> : null}
      {front ? <Svg width={size} height={size * 0.75} viewBox="0 0 240 180" style={layer}>{front()}</Svg> : null}
    </View>
  );
});
