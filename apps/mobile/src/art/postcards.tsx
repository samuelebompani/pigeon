import React, { memo, useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { PigeonStyle, PostcardDesign } from '@pigeon/shared';
import { PipPoster, type PipPose } from '../components/PipPoster';
import { ART, At, C, Cloud, E, heart, P, R, Star } from './kit';

const INK = ART.ink;
type Card = { sky: [string, string, string]; draw: () => React.ReactNode; /** Where the sender's pigeon goes, in the 320 x 180 drawing. */ pip: { pose: PipPose; x: number; y: number; size: number; flip?: boolean } };

const Balloon = ({ x, y, k = 1, a, b }: { x: number; y: number; k?: number; a: string; b: string }) => (
  <At x={x} y={y} k={k}>
    <P d="M-10 18L-5 31M10 18L5 31" s={INK} w={1.8} /><R x={-6} y={30} w={12} h={9} r={2} f={ART.wood} s={INK} line={2} />
    <P d="M0 -24C18 -24 25 -10 22 2C20 12 10 20 8 21H-8C-10 20 -20 12 -22 2C-25 -10 -18 -24 0 -24Z" f={a} s={INK} w={2.2} />
    <P d="M0 -24C8 -16 9 8 4 21H-4C-9 8 -8 -16 0 -24Z" f={b} />
  </At>
);

const CARDS: Record<PostcardDesign, Card> = {
  skyline: {
    sky: ['#8CC9F5', '#CFE9FB', '#FFE3D3'],
    pip: { pose: 'fly', x: 146, y: 6, size: 92 },
    draw: () => (
      <>
        <C x={46} y={44} r={19} f="#FFD45C" /><Cloud x={104} y={32} k={0.7} /><Cloud x={276} y={42} k={0.85} o={0.9} />
        <P d="M0 180V112H26V96H52V120H84V84H108V116H150V100H182V122H214V90H240V112H272V98H298V118H320V180Z" f="#B9CBE6" />
        <R x={14} y={104} w={42} h={90} r={3} f="#FF9DB8" s={INK} line={2.2} /><R x={64} y={88} w={36} h={110} r={3} f="#FFD9A0" s={INK} line={2.2} />
        <P d="M64 88L82 68L100 88Z" f="#E8916F" s={INK} w={2.2} />
        <P d="M124 180V84C124 70 156 70 156 84V180Z" f="#9ADCC4" s={INK} w={2.2} /><P d="M140 73V56" s={INK} w={2.2} />
        <R x={172} y={112} w={48} h={80} r={3} f="#A9A0E6" s={INK} line={2.2} /><R x={234} y={96} w={36} h={100} r={3} f="#8CC9F5" s={INK} line={2.2} /><R x={278} y={118} w={36} h={80} r={3} f="#FFC9D6" s={INK} line={2.2} />
        {[[22, 114, 3], [71, 98, 2], [131, 92, 2], [180, 122, 3], [241, 106, 2], [285, 128, 2]].map(([x, y, n]) => [0, 1, 2].map((r) => Array.from({ length: n }, (_, j) => (
          <R key={`${x}${r}${j}`} x={x + j * 12} y={y + r * 16} w={7} h={9} r={1.5} f="#FFF7EC" />
        ))))}
        <P d="M-8 166C40 158 60 170 100 164C160 156 220 172 328 162V192H-8Z" f="#7CC67F" s={INK} w={2.2} />
      </>
    ),
  },
  sea: {
    sky: ['#8CC9F5', '#C9ECF8', '#FFF0D9'],
    pip: { pose: 'front', x: 208, y: 78, size: 100 },
    draw: () => (
      <>
        <C x={74} y={48} r={34} f="#FFF3C4" o={0.6} /><C x={74} y={48} r={21} f="#FFD45C" /><Cloud x={196} y={34} k={0.9} />
        <P d="M128 58C133 52 138 52 142 57C146 52 151 52 156 58" s={INK} w={2.2} /><P d="M232 62C236 57 240 57 243 61C246 57 250 57 254 62" s={INK} w={2} />
        <R x={0} y={92} w={320} h={60} f="#6CC4DE" /><P d="M0 118C40 112 80 122 130 117C190 112 250 122 320 115V160H0Z" f="#4FB0D2" />
        <At x={116} y={104} k={1.05}><P d="M-34 0H34L24 14H-24Z" f="#FFFFFF" s={INK} /><P d="M-2 -4V-56L-28 -8H-4M4 -8V-46L26 -8Z" f={ART.pinkStrong} s={INK} /></At>
        <P d="M20 108H46M180 104H204M284 106H310M40 128H70M160 132H190" s="#D6F4FA" w={3} />
        <P d="M0 142C50 132 110 150 170 142C230 134 280 146 320 138V180H0Z" f="#FFFFFF" o={0.85} /><P d="M0 149C50 139 110 157 170 149C230 141 280 153 320 145V180H0Z" f="#FBE3B4" />
        <At x={42} y={160} k={0.8} a={-12}><P d="M0 -11L3.400 -3.500L11 -3L5 2.500L7 10L0 6L-7 10L-5 2.500L-11 -3L-3.400 -3.500Z" f={ART.orange} s={INK} /></At>
        <At x={112} y={164} k={0.72}><P d="M0 12C-10 12 -20 2 -18 -8C-16 -16 -8 -18 0 -18C8 -18 16 -16 18 -8C20 2 10 12 0 12Z" f="#FFD9C2" s={INK} w={3} /><P d="M0 10V-16M-3 10C-9 2 -11 -6 -9 -14M3 10C9 2 11 -6 9 -14" s="#E8916F" w={2.6} /></At>
      </>
    ),
  },
  mountains: {
    sky: ['#A9CBEF', '#DCEBFA', '#FFEFE4'],
    pip: { pose: 'walk', x: 122, y: 92, size: 92 },
    draw: () => (
      <>
        <C x={262} y={42} r={18} f="#FFD45C" /><Cloud x={150} y={30} k={0.75} />
        <P d="M-20 160L74 40L150 134L212 66L340 170Z" f="#A9B8DE" s={INK} w={2.2} />
        <P d="M74 40L46 76L60 88L72 74L86 90L104 77ZM212 66L188 92L202 100L212 90L226 104L240 89Z" f="#FFFFFF" />
        <P d="M-8 134C60 108 120 134 180 124C240 114 290 122 328 114V192H-8Z" f="#9BD88F" s={INK} w={2.2} />
        <Balloon x={290} y={78} k={0.85} a={ART.pinkStrong} b="#FFF7EC" /><Balloon x={176} y={48} k={0.6} a={ART.yellow} b={ART.mint} />
        {[[22, 148, 1], [50, 156, 0.8], [268, 146, 1.05], [298, 154, 0.8]].map(([x, y, k]) => <At key={x} x={x} y={y} k={k}><R x={-3} y={-4} w={6} h={10} f={ART.woodDark} /><P d="M-18 -4L0 -30L18 -4ZM-13 -18L0 -42L13 -18Z" f="#4FA184" s={INK} w={2} /></At>)}
        <P d="M-8 160C70 144 130 166 200 156C250 150 290 160 328 154V192H-8Z" f="#7CC67F" s={INK} w={2.2} />
        {[[100, 168], [226, 170], [72, 172]].map(([x, y]) => <React.Fragment key={x}><C x={x} y={y} r={3.4} f="#FFFFFF" /><C x={x} y={y} r={1.3} f={ART.orange} /></React.Fragment>)}
      </>
    ),
  },
  piazza: {
    sky: ['#FFC2A6', '#FFDCC4', '#FFF3E2'],
    pip: { pose: 'peck', x: 40, y: 88, size: 96 },
    draw: () => (
      <>
        <C x={52} y={52} r={20} f="#FFF3C4" /><Cloud x={118} y={30} k={0.65} o={0.8} />
        <R x={-4} y={68} w={80} h={80} f="#F9C98F" s={INK} line={2.2} /><R x={76} y={82} w={70} h={66} f="#FFC9D6" s={INK} line={2.2} /><R x={222} y={74} w={102} h={74} f="#F4E1A8" s={INK} line={2.2} />
        {[[8, 78], [32, 78], [56, 78], [86, 92], [106, 92], [126, 92], [234, 84], [260, 84], [286, 84]].map(([x, y]) => <R key={x} x={x} y={y} w={12} h={16} r={2} f="#7FA9CE" s={INK} line={1.6} />)}
        {[6, 30, 54, 84, 104, 124, 232, 260, 288].map((x) => <P key={x} d={`M${x} 148V122a8 8 0 0 1 16 0V148Z`} f="#A9745C" />)}
        <P d="M160 148V46H208V148Z" f="#FFF0DC" s={INK} w={2.2} /><P d="M154 46H214L184 14Z" f="#E8916F" s={INK} w={2.2} /><C x={184} y={68} r={13} f="#FFFFFF" s={INK} w={2.2} /><P d="M184 68V60M184 68L190 71" s={INK} w={2} />
        <P d="M176 148V116C176 104 192 104 192 116V148Z" f="#A9745C" />
        <R x={0} y={146} w={320} h={34} f="#F0E0D2" /><P d="M0 147H320M0 160H320M60 147L30 180M120 147L106 180M180 147L184 180M240 147L262 180M296 147L334 180" s="#CDB9AC" w={2} />
        <At x={256} y={160} k={0.72}><P d="M-7 -20V-60H7V-20Z" f="#FFFFFF" s={INK} /><P d="M-28 -60C-24 -46 24 -46 28 -60Z" f="#8CC9F5" s={INK} /><P d="M0 -62V-82C-6 -96 -18 -88 -20 -68M0 -82C6 -96 18 -88 20 -68" s="#6CB4E8" w={4} /><P d="M-52 -22H52L44 2H-44Z" f="#FFFFFF" s={INK} /><E x={0} y={-22} rx={52} ry={8} f="#8CC9F5" s={INK} /></At>
      </>
    ),
  },
  night: {
    sky: ['#1D2450', '#3F3F80', '#8A6BA8'],
    pip: { pose: 'sleep', x: 112, y: 68, size: 94 },
    draw: () => (
      <>
        {[[26, 28, 5], [70, 62, 3.5], [112, 24, 4], [154, 46, 3], [210, 20, 4.5], [300, 70, 4], [288, 22, 3], [40, 92, 3]].map(([x, y, r]) => <Star key={x} x={x} y={y} r={r * 1.6} />)}
        <C x={252} y={48} r={34} f="#FFF3C4" o={0.14} /><P d="M260 24A25 25 0 1 0 276 58A20 20 0 0 1 260 24Z" f="#FFF3C4" />
        <P d="M0 180V116H30V102H60V122H96V96H124V124H214V104H246V120H284V98H320V180Z" f="#34376F" />
        {[[10, 126], [40, 112], [74, 132], [104, 106], [222, 114], [256, 130], [294, 108], [306, 124]].map(([x, y]) => <R key={x} x={x} y={y} w={8} h={10} r={1.5} f="#FFDF8C" />)}
        <P d="M268 154V116H296V158" f="#8A6A86" s={INK} w={2.2} /><R x={263} y={110} w={38} h={10} r={3} f="#A5809C" s={INK} line={2.2} />
        <R x={0} y={150} w={320} h={34} f="#84496A" />
        {Array.from({ length: 15 }, (_, j) => <P key={j} d={`M${-6 + j * 23} 156h23v12a11.500 11.500 0 0 1 -23 0Z`} f={j % 3 ? '#9A5A72' : '#84496A'} s={INK} w={1.8} />)}
        <R x={-6} y={146} w={332} h={11} r={4} f="#B0708A" s={INK} line={2.2} />
      </>
    ),
  },
  love: {
    sky: ['#FFC9D6', '#FFDCE5', '#FFF1F4'],
    pip: { pose: 'coo', x: 62, y: 66, size: 104 },
    draw: () => (
      <>
        <At x={160} y={80} k={8.4}><P d={heart} f="#FFFFFF" o={0.55} /></At>
        {[[34, 36, 1.5, -14, ART.pinkStrong], [286, 40, 1.7, 14, ART.coral], [250, 88, 1, -8, '#FFFFFF'], [28, 96, 1, 12, '#FFFFFF'], [120, 26, 1, 8, ART.coral], [212, 22, 1.2, -10, '#FFFFFF'], [300, 104, 1.1, -16, ART.pinkStrong]].map(([x, y, k, a, f]) => (
          <At key={x as number} x={x as number} y={y as number} k={k as number} a={a as number}><P d={heart} f={f as string} s={f === '#FFFFFF' ? undefined : INK} w={1.6} /></At>
        ))}
        <P d="M-8 154C60 140 120 160 180 150C240 142 290 154 328 146V192H-8Z" f="#FF9DB8" s={INK} w={2.2} />
        <At x={214} y={152}><P d="M-26 -30H26L20 0H-20Z" f="#8CC9F5" s={INK} /><P d="M-12 -30C-14 -46 -20 -50 -22 -58M0 -30V-62M12 -30C14 -44 20 -48 24 -56" s={ART.leafDeep} w={3} />
          {[[-23, -62, ART.coral], [0, -68, '#FFFFFF'], [25, -60, ART.yellow]].map(([x, y, f]) => <React.Fragment key={x as number}>{[0, 72, 144, 216, 288].map((a) => <At key={a} x={x as number} y={y as number} a={a}><E x={0} y={-7} rx={4.6} ry={6} f={f as string} s={INK} w={1.6} /></At>)}<C x={x as number} y={y as number} r={4} f="#F6BE3B" s={INK} w={1.6} /></React.Fragment>)}
          <R x={-29} y={-34} w={58} h={9} r={3} f="#BFE3FA" s={INK} line={2.4} />
        </At>
      </>
    ),
  },
};

export type PostcardArtProps = {
  design: PostcardDesign; width: number; height: number;
  /** The sender's pigeon stands in the picture, dressed as it is. null: only the landscape. */
  pigeon?: Partial<PigeonStyle> | null;
};

/** The picture side of a postcard: 16:9, cropped to fill the box. */
export const PostcardArt = memo(function PostcardArt({ design, width, height, pigeon = null }: PostcardArtProps) {
  const id = `card${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const { sky, draw, pip } = CARDS[design] ?? CARDS.skyline;
  const scale = Math.max(width / 320, height / 180);
  return (
    <View style={{ width, height, overflow: 'hidden' }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">
        <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">{sky.map((color, j) => <Stop key={j} offset={[0, 0.5, 0.85][j]} stopColor={color} />)}</LinearGradient></Defs>
        <Rect x={0} y={0} width={320} height={180} fill={`url(#${id})`} />
        {draw()}
      </Svg>
      {pigeon ? (
        <PipPoster
          pose={pip.pose} style={pigeon} size={pip.size * scale} flip={pip.flip}
          containerStyle={{ position: 'absolute', left: (width - 320 * scale) / 2 + pip.x * scale, top: (height - 180 * scale) / 2 + pip.y * scale }}
        />
      ) : null}
    </View>
  );
});
