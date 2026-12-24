import React, { memo, useId } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ART, At, C, Cloud, E, P, R, Star } from './kit';

export const SCENERY_LAYERS = ['sky', 'back', 'front'] as const;
export type SceneryLayer = (typeof SCENERY_LAYERS)[number];

/** Same keys as NEST_SCENERIES in @pigeon/shared. */
export const SCENERIES = ['rooftop', 'balcony', 'piazza', 'park', 'seaside', 'snow', 'night_city', 'space'] as const;
export type Scenery = (typeof SCENERIES)[number];

type Scene = {
  /** Sky from top to bottom: by day, by night. */
  sky: [day: string[], night: string[]];
  far: (night: boolean) => React.ReactNode;
  back: (night: boolean) => React.ReactNode;
  front: (night: boolean) => React.ReactNode;
};

const INK = ART.ink;
const NIGHT = ['#232A52', '#46457F', '#8A6BA8'];
const DAY = ['#8CC9F5', '#C4E6FA', '#FFE9E0'];
const STARS = [[30, 40, 4], [78, 88, 2.6], [120, 30, 3.2], [168, 66, 2.4], [232, 26, 3.6], [262, 84, 2.6], [366, 30, 3], [392, 96, 3.6], [8, 118, 2.6], [206, 112, 2]];

function Heavens({ night, sun = [318, 62], clouds = true }: { night: boolean; sun?: [number, number]; clouds?: boolean }) {
  const [x, y] = sun;
  return night ? (
    <>
      {STARS.filter(([sx, sy]) => Math.hypot(sx - x, sy - y) > 40).map(([sx, sy, r]) => <Star key={sx} x={sx} y={sy} r={r * 1.5} />)}
      <C x={x} y={y} r={40} f="#FFF3C4" o={0.12} />
      <P d={`M${x + 8} ${y - 24}A25 25 0 1 0 ${x + 24} ${y + 10}A20 20 0 0 1 ${x + 8} ${y - 24}Z`} f="#FFF3C4" />
    </>
  ) : (
    <>
      <C x={x} y={y} r={44} f="#FFF3C4" o={0.45} /><C x={x} y={y} r={27} f="#FFD45C" />
      {clouds ? <><Cloud x={86} y={62} k={1.15} o={0.95} /><Cloud x={212} y={36} k={0.7} o={0.8} /><Cloud x={386} y={112} k={0.85} o={0.85} /></> : null}
    </>
  );
}

/** A small house window; lit in the evening. */
const Win = ({ x, y, w = 13, h = 17, lit }: { x: number; y: number; w?: number; h?: number; lit: boolean }) => (
  <R x={x} y={y} w={w} h={h} r={2.5} f={lit ? '#FFDF8C' : '#7FA9CE'} o={lit ? 1 : 0.75} />
);

const Tree = ({ x, y, k = 1, night }: { x: number; y: number; k?: number; night: boolean }) => (
  <At x={x} y={y} k={k}>
    <P d="M-6 0L-4 -40H4L6 0Z" f={night ? '#4B3B52' : '#A06B46'} s={INK} />
    <P d="M-34 -52C-44 -74 -26 -92 -14 -88C-10 -108 18 -108 20 -88C40 -90 46 -64 32 -52C28 -34 -26 -34 -34 -52Z" f={night ? '#3F7F78' : '#7CC68D'} s={INK} />
    <P d="M-24 -62C-26 -72 -20 -78 -12 -78M4 -92C10 -92 13 -88 13 -84" s={night ? '#62A79A' : '#B5E6B4'} w={4} />
  </At>
);

const Pot = ({ x, y, k = 1, flower = ART.coral }: { x: number; y: number; k?: number; flower?: string }) => (
  <At x={x} y={y} k={k}>
    <P d="M0 -22C-3 -34 -10 -38 -16 -38M0 -22C0 -36 2 -44 4 -50M0 -22C6 -32 12 -36 18 -36" s={ART.leafDeep} w={3} />
    <P d="M-4 -28C-14 -26 -16 -32 -14 -34C-8 -36 -4 -32 -4 -28ZM5 -28C14 -24 18 -28 17 -31C12 -34 6 -32 5 -28Z" f={ART.leaf} s={INK} w={1.8} />
    {[[-17, -40], [4, -53], [19, -38]].map(([cx, cy]) => (
      <React.Fragment key={cx}><C x={cx} y={cy} r={7} f={flower} s={INK} w={2} /><C x={cx} y={cy} r={2.4} f="#FFE9A8" /></React.Fragment>
    ))}
    <P d="M-14 -22H14L10 0H-10Z" f="#E08A5F" s={INK} /><R x={-16} y={-26} w={32} h={8} r={2.5} f="#EE9F73" s={INK} line={2.4} />
  </At>
);

const SCENES: Record<Scenery, Scene> = {
  rooftop: {
    sky: [DAY, NIGHT],
    far: (n) => <Heavens night={n} />,
    back: (n) => {
      const wall = n ? ['#5A5788', '#6B6296', '#4F4D7C'] : ['#FFD9C2', '#FFC9D6', '#FBE6B8'];
      const roof = n ? '#7D5078' : '#E8916F';
      return (
        <>
          <P d="M-40 210C20 160 70 176 120 158C190 134 260 168 320 150C370 138 410 150 440 144V300H-40Z" f={n ? '#3F4377' : '#BFE3D6'} />
          {[[-20, 168, 84, 0], [72, 186, 66, 1], [146, 160, 78, 2], [236, 182, 70, 0], [314, 164, 90, 1]].map(([x, y, w, c]) => (
            <React.Fragment key={x}>
              <R x={x} y={y} w={w} h={140} f={wall[c]} />
              <P d={`M${x - 7} ${y}L${x + w / 2} ${y - 25}L${x + w + 7} ${y}Z`} f={roof} />
              {[0, 1, 2].map((j) => <Win key={j} x={x + 9 + j * ((w - 30) / 2)} y={y + 16} lit={n && j !== c} />)}
            </React.Fragment>
          ))}
          <P d="M196 160V112C196 98 222 98 222 112V160Z" f={wall[0]} /><P d="M192 110L209 84L226 110Z" f={roof} />
          <P d="M203 134V122C203 116 215 116 215 122V134Z" f={n ? '#FFDF8C' : '#A97C6A'} />
        </>
      );
    },
    front: (n) => {
      const tile = n ? ['#9A5A72', '#84496A'] : ['#EE9C78', '#E3835F'];
      return (
        <>
          <P d="M354 148C348 138 360 132 354 120C350 112 358 106 356 98" s="#FFFFFF" w={6} o={n ? 0.25 : 0.7} />
          <P d="M334 226V166H374V232" f={n ? '#8A6A86' : '#E9C7B0'} s={INK} /><R x={328} y={158} w={52} h={13} r={3} f={n ? '#A5809C' : '#F7DECB'} s={INK} line={2.4} />
          <P d="M340 182H352M356 194H368M341 206H353" s={INK} w={1.8} o={0.4} />
          <P d="M42 228V150M22 160H62M27 172H57M32 150V170M52 150V170" s={INK} w={3} />
          <R x={-40} y={226} w={480} h={80} f={tile[1]} />
          {[2, 1, 0].map((row) => Array.from({ length: 21 }, (_, j) => (
            <P key={`${row}${j}`} d={`M${-50 + j * 25 + (row % 2) * 12} ${222 + row * 25}h25v17a12.500 12.500 0 0 1 -25 0Z`} f={(j + row) % 3 ? tile[0] : tile[1]} s={INK} w={1.8} />
          )))}
          <R x={-40} y={214} w={480} h={14} r={5} f={n ? '#B0708A' : '#F7B596'} s={INK} line={2.4} />
        </>
      );
    },
  },
  balcony: {
    sky: [['#FFD2C2', '#FFE3D3', '#FFF3E2'], NIGHT],
    far: (n) => <Heavens night={n} sun={[84, 70]} clouds={false} />,
    back: (n) => (
      <>
        <P d="M-40 200C20 176 70 190 120 176C160 168 180 176 200 172V300H-40Z" f={n ? '#454A7E' : '#BCDDC4'} />
        {[[14, 176], [40, 182], [104, 172]].map(([x, y]) => <P key={x} d={`M${x} ${y + 22}C${x - 9} ${y} ${x - 4} ${y - 30} ${x} ${y - 40}C${x + 4} ${y - 30} ${x + 9} ${y} ${x} ${y + 22}Z`} f={n ? '#33446F' : '#6FAF8C'} />)}
        <R x={196} y={-300} w={260} h={620} f={n ? '#6A5C92' : '#F9C98F'} />
        <R x={196} y={-300} w={9} h={620} f={n ? '#7D6EA6' : '#FFDDB0'} />
        <P d="M252 246V76C252 40 340 40 340 76V246Z" f={n ? '#FFDF8C' : '#8FB9D8'} s={INK} />
        <P d="M296 50V246M252 100H340M252 160H340" s={n ? '#8A6A56' : '#FFF7EC'} w={4} />
        <P d="M252 80H226V246H252ZM340 80H366V246H340Z" f={n ? '#3E7F80' : '#6DB59B'} s={INK} />
        {[96, 114, 132, 150].map((y) => <P key={y} d={`M231 ${y}H247M345 ${y}H361`} s={INK} w={2} o={0.45} />)}
      </>
    ),
    front: (n) => (
      <>
        <R x={-40} y={248} w={480} h={60} f={n ? '#8078A6' : '#EBDCD0'} /><R x={-40} y={242} w={480} h={13} r={4} f={n ? '#968DBA' : '#FFF3E8'} s={INK} line={2.4} />
        <R x={-40} y={170} w={480} h={8} r={4} f={INK} />
        {Array.from({ length: 24 }, (_, j) => <P key={j} d={`M${-34 + j * 20} 178V242`} s={INK} w={3} o={0.9} />)}
        <Pot x={34} y={246} k={1.1} /><Pot x={366} y={246} k={1.15} flower={ART.pinkStrong} />
        <P d="M-40 30C60 70 180 66 300 24C350 10 400 20 440 34" s={INK} w={1.8} />
        {[[16, 47], [66, 57], [120, 59], [176, 53], [232, 42], [288, 27], [350, 18], [404, 24]].map(([x, y], j) => (
          <React.Fragment key={x}>{n ? <C x={x} y={y + 7} r={12} f="#FFE9A8" o={0.3} /> : null}<C x={x} y={y + 7} r={5} f={[ART.yellow, ART.pinkStrong, ART.mint][j % 3]} s={INK} w={1.8} /></React.Fragment>
        ))}
      </>
    ),
  },
  piazza: {
    sky: [DAY, NIGHT],
    far: (n) => <Heavens night={n} sun={[62, 60]} />,
    back: (n) => {
      const wall = n ? ['#7A5C8C', '#64588E', '#87678F'] : ['#F9C98F', '#FFD2C2', '#F4E1A8'];
      const block = (x: number, w: number, top: number, c: number) => (
        <React.Fragment key={x}>
          <R x={x} y={top} w={w} h={238 - top} f={wall[c]} />
          <R x={x - 3} y={top - 7} w={w + 6} h={8} r={2} f={n ? '#4F4676' : '#D98E6A'} />
          {[0, 1].map((row) => [0, 1, 2].map((j) => <Win key={`${row}${j}`} x={x + 12 + j * ((w - 38) / 2)} y={top + 14 + row * 30} w={14} h={19} lit={n && (row + j + c) % 2 === 0} />))}
          {[0, 1, 2].map((j) => <P key={j} d={`M${x + 7 + (j * (w - 14)) / 3} 238V202a${(w - 26) / 6} ${(w - 26) / 6} 0 0 1 ${(w - 26) / 3} 0V238Z`} f={n ? '#3B3763' : '#A9745C'} />)}
        </React.Fragment>
      );
      return (
        <>
          {block(-40, 104, 116, 0)}{block(64, 92, 132, 1)}{block(262, 88, 128, 2)}{block(350, 96, 108, 0)}
          <R x={176} y={62} w={52} h={176} f={n ? '#A08BB4' : '#FFF0DC'} /><P d="M170 62H234L202 22Z" f={n ? '#6A4F80' : '#D98E6A'} />
          <P d="M202 22V8M202 9H214V16H202" f={ART.coral} s={INK} w={1.8} />
          <C x={202} y={92} r={16} f={n ? '#FFE9A8' : '#FFFFFF'} s={INK} /><P d="M202 92V82M202 92L209 96" s={INK} />
          <P d="M192 150V130C192 119 212 119 212 130V150Z" f={n ? '#4A416E' : '#B98E78'} /><P d="M190 238V206C190 190 214 190 214 206V238Z" f={n ? '#4A416E' : '#A9745C'} />
        </>
      );
    },
    front: (n) => {
      const stone = n ? '#A7A3C6' : '#F6F1EC';
      const joint = n ? '#57527F' : '#CDB9AC';
      return (
        <>
          <R x={-40} y={234} w={480} h={70} f={n ? '#6C6796' : '#EBDDD2'} />
          {[246, 264, 284].map((y) => <P key={y} d={`M-40 ${y}H440`} s={joint} w={2} />)}
          {Array.from({ length: 13 }, (_, j) => <P key={j} d={`M${200 + (j - 6) * 26} 235L${200 + (j - 6) * 58} 300`} s={joint} w={2} />)}
          <At x={334} y={262}>
            <E x={0} y={4} rx={66} ry={9} f={INK} o={0.16} />
            <P d="M-7 -20V-62H7V-20Z" f={stone} s={INK} />
            <P d="M-30 -62C-26 -48 26 -48 30 -62Z" f={stone} s={INK} /><E x={0} y={-62} rx={30} ry={5} f="#8CC9F5" s={INK} />
            <P d="M0 -64V-84C-6 -98 -20 -92 -22 -70M0 -84C6 -98 20 -92 22 -70" s="#BFE4FA" w={3.4} />
            <P d="M-58 -22H58L50 2H-50Z" f={stone} s={INK} /><E x={0} y={-22} rx={58} ry={9} f="#8CC9F5" s={INK} /><P d="M-36 -22C-28 -25 -20 -19 -12 -22M12 -20C20 -23 28 -17 36 -21" s="#FFFFFF" w={2.4} />
          </At>
          <At x={46} y={262}>
            {n ? <C x={0} y={-110} r={34} f="#FFE9A8" o={0.25} /> : null}
            <P d="M0 0V-94M-11 0H11M-6 -14H6" s={INK} w={5} /><P d="M-10 -98H10L7 -122H-7Z" f={n ? '#FFE9A8' : '#FFFFFF'} s={INK} /><P d="M-12 -122H12L0 -132Z" f={INK} s={INK} />
          </At>
        </>
      );
    },
  },
  park: {
    sky: [['#9AD4F5', '#CFEDF6', '#F0FAE4'], NIGHT],
    far: (n) => <Heavens night={n} sun={[330, 58]} />,
    back: (n) => (
      <>
        <P d="M-40 190C30 140 110 160 170 170C240 130 330 140 440 178V300H-40Z" f={n ? '#3C5C80' : '#BFE6B8'} />
        {[[6, 180, 0.62], [62, 172, 0.8], [128, 176, 0.6], [262, 170, 0.66], [322, 170, 0.86], [392, 178, 0.66]].map(([x, y, k]) => (
          <At key={x} x={x} y={y} k={k}><P d="M-4 24V-20H4V24Z" f={n ? '#3E3A5E' : '#B08362'} /><E x={0} y={-36} rx={32} ry={34} f={n ? '#3F7F78' : '#8FD19A'} /><E x={-8} y={-44} rx={14} ry={13} f={n ? '#559A8E' : '#B5E6B4'} /></At>
        ))}
        <P d="M-40 210C60 184 150 206 220 200C300 192 380 206 440 198V300H-40Z" f={n ? '#357065' : '#9BD88F'} />
        <E x={214} y={222} rx={86} ry={15} f={n ? '#5B78B8' : '#8CC9F5'} /><P d="M166 220C178 216 186 224 198 220M226 226C238 222 246 230 258 226" s="#FFFFFF" w={2.4} o={0.7} />
      </>
    ),
    front: (n) => {
      const wood = n ? '#96698A' : '#E5A06C';
      return (
        <>
          <P d="M-40 246C60 230 160 244 230 240C310 236 390 246 440 238V300H-40Z" f={n ? '#2F6158' : '#7CC67F'} />
          <P d="M120 300C150 270 190 256 214 242C236 242 226 262 262 300Z" f={n ? '#7B76A0' : '#F3E0BE'} />
          <Tree x={32} y={252} k={1.35} night={n} />
          <At x={332} y={254}>
            <E x={0} y={3} rx={62} ry={7} f={INK} o={0.16} />
            <P d="M-40 0V-26M40 0V-26M-44 -26V-58M44 -26V-58" s={INK} w={5} />
            <R x={-54} y={-60} w={108} h={9} r={3} f={wood} s={INK} line={2.2} /><R x={-54} y={-46} w={108} h={9} r={3} f={wood} s={INK} line={2.2} />
            <R x={-58} y={-30} w={116} h={10} r={3} f={n ? '#A87699' : '#F0B27F'} s={INK} line={2.2} />
          </At>
          {[[96, 268], [146, 284], [284, 280], [386, 272], [18, 282]].map(([x, y], j) => (
            <At key={x} x={x} y={y}><P d="M0 8V-2" s={ART.leafDeep} w={2} />{[0, 72, 144, 216, 288].map((a) => <At key={a} a={a}><E x={0} y={-5} rx={2.6} ry={3.6} f={[ART.white, ART.pinkStrong, ART.yellow][j % 3]} /></At>)}<C x={0} y={0} r={2.2} f={ART.orange} /></At>
          ))}
        </>
      );
    },
  },
  seaside: {
    sky: [['#8CC9F5', '#BFE7F7', '#FFF0D9'], NIGHT],
    far: (n) => <Heavens night={n} sun={[250, 66]} />,
    back: (n) => {
      const sea = n ? ['#3F5DA0', '#34508E'] : ['#6CC4DE', '#4FB0D2'];
      const glints = n ? [[232, 170, 40], [240, 182, 24], [226, 196, 48]] : [[232, 168, 44], [60, 178, 26], [330, 176, 30], [120, 204, 34], [300, 206, 40]];
      return (
        <>
          <R x={-40} y={156} w={480} h={100} f={sea[0]} /><P d="M-40 190C40 184 100 196 180 190C260 184 340 196 440 188V260H-40Z" f={sea[1]} />
          {glints.map(([x, y, w]) => <P key={`${x}${y}`} d={`M${x} ${y}h${w}`} s={n ? '#FFF3C4' : '#C9F0F6'} w={3} o={0.75} />)}
          <P d="M350 160C360 128 386 122 402 130C420 118 436 134 450 160Z" f={n ? '#4C5688' : '#A9CFA6'} />
          {n ? <P d="M389 88L250 56V108Z" f="#FFF3C4" o={0.2} /> : null}
          <P d="M360 130L363 94H379L382 130Z" f="#FFFFFF" s={INK} /><P d="M362 118L362.800 107H379.200L380 118Z" f={ART.coral} />
          <P d="M361 94H381V82H361ZM358 82L371 70L384 82Z" f={n ? '#FFE9A8' : ART.coral} s={INK} />
          <At x={112} y={176}><P d="M-34 0H34L24 14H-24Z" f="#FFFFFF" s={INK} /><P d="M-2 -4V-62L-30 -8H-4M4 -8V-52L28 -8Z" f={ART.pinkStrong} s={INK} /></At>
        </>
      );
    },
    front: (n) => (
      <>
        <P d="M-40 232C40 222 110 242 200 232C290 222 360 240 440 228V300H-40Z" f="#FFFFFF" o={n ? 0.35 : 0.85} />
        <P d="M-40 240C40 230 110 250 200 240C290 230 360 248 440 236V300H-40Z" f={n ? '#8C7BA0' : '#FBE3B4'} />
        {[[60, 284], [150, 286], [236, 268], [286, 288], [180, 262]].map(([x, y]) => <P key={x} d={`M${x} ${y}h7`} s={n ? '#75658B' : '#E3C287'} w={3} />)}
        <At x={52} y={262}>
          <E x={16} y={8} rx={46} ry={7} f={INK} o={0.14} /><P d="M0 8L-10 -92" s={INK} w={4.4} />
          <P d="M-72 -66C-66 -106 20 -118 48 -78C38 -84 28 -82 22 -76C12 -86 -2 -84 -10 -76C-22 -82 -36 -78 -42 -68C-52 -74 -64 -72 -72 -66Z" f={ART.coral} s={INK} />
          <P d="M-10 -76C-22 -82 -36 -78 -42 -68C-40 -90 -26 -101 -13 -102C-8 -96 -7 -86 -10 -76ZM22 -76C28 -82 38 -84 48 -78C38 -92 22 -101 4 -102C14 -96 20 -86 22 -76Z" f={ART.cream} s={INK} w={2} />
        </At>
        <At x={346} y={272}><E x={0} y={2} rx={36} ry={6} f={INK} o={0.14} /><P d="M-30 0V-22H-22V-16H-14V-22H-6V-34H6V-22H14V-16H22V-22H30V0Z" f={n ? '#A592B4' : '#F3CE8C'} s={INK} /><P d="M-6 0V-8C-6 -14 6 -14 6 -8V0Z" f={INK} o={0.55} /><P d="M0 -34V-52L15 -46L0 -41" f={ART.mint} s={INK} /></At>
        <At x={240} y={280} a={14}><P d="M0 -11L3.400 -3.500L11 -3L5 2.500L7 10L0 6L-7 10L-5 2.500L-11 -3L-3.400 -3.500Z" f={ART.orange} s={INK} w={2} /></At>
      </>
    ),
  },
  snow: {
    sky: [['#A9CBEF', '#D3E6F8', '#F8EEF6'], ['#1F2A56', '#3D4C86', '#7C86BE']],
    far: (n) => <Heavens night={n} sun={[70, 64]} />,
    back: (n) => (
      <>
        <P d="M-40 214L40 112L92 170L170 74L250 170L304 116L440 226V300H-40Z" f={n ? '#5B6AA5' : '#A9BFE0'} />
        <P d="M170 74L140 111L156 122L168 110L182 126L202 113ZM40 112L20 138L36 146L46 136L62 137ZM304 116L280 141L296 150L306 140L330 137Z" f="#FFFFFF" />
        <P d="M-40 220C40 180 120 214 200 204C290 192 360 206 440 194V300H-40Z" f={n ? '#93A2D2' : '#E4EEF9'} />
        {[[4, 214, 0.9], [44, 222, 1.15], [92, 214, 0.75], [296, 208, 0.8], [402, 216, 1.1]].map(([x, y, k]) => (
          <At key={x} x={x} y={y} k={k}><R x={-4} y={-6} w={8} h={12} f={n ? '#3E3A5E' : '#9A6E50'} /><P d="M-27 -6L0 -44L27 -6ZM-21 -26L0 -60L21 -26ZM-14 -46L0 -74L14 -46Z" f={n ? '#2F6A70' : '#63AE93'} /><P d="M-14 -46L0 -74L14 -46C8 -50 4 -44 0 -49C-4 -44 -8 -50 -14 -46Z" f="#FFFFFF" o={0.95} /></At>
        ))}
        <At x={348} y={214}><P d="M-34 8V-24H34V8Z" f={n ? '#7B5470' : '#C98A54'} s={INK} /><P d="M-44 -22L0 -56L44 -22C34 -18 28 -26 20 -20C12 -16 6 -26 -2 -20C-10 -16 -16 -26 -24 -20C-32 -16 -36 -24 -44 -22Z" f="#FFFFFF" s={INK} /><Win x={-22} y={-14} w={15} h={14} lit /><P d="M8 8V-12H22V8Z" f={n ? '#54384F' : '#8A5A3A'} /></At>
      </>
    ),
    front: (n) => (
      <>
        <P d="M-40 250C40 226 110 246 200 240C290 232 370 250 440 232V300H-40Z" f={n ? '#C3CDEE' : '#FFFFFF'} /><P d="M-40 280C60 262 150 284 240 274C320 266 390 280 440 270V300H-40Z" f={n ? '#A9B6E2' : '#E9F1FB'} />
        <At x={58} y={268}>
          <E x={0} y={3} rx={34} ry={6} f={INK} o={0.12} />
          <C x={0} y={-22} r={25} f="#FFFFFF" s={INK} /><C x={0} y={-60} r={18} f="#FFFFFF" s={INK} />
          <P d="M-22 -30L-42 -46M-36 -42L-40 -34M22 -30L42 -42" s={ART.woodDark} w={3} />
          <P d="M-15 -48C-6 -42 6 -42 15 -48L16 -41C6 -35 -6 -35 -16 -41ZM8 -40L14 -20L5 -19L2 -38Z" f={ART.coral} s={INK} w={2} />
          <C x={-6} y={-64} r={2.4} f={INK} /><C x={7} y={-64} r={2.4} f={INK} /><P d="M0 -60L15 -56L0 -54Z" f={ART.orange} s={INK} w={1.8} /><C x={0} y={-22} r={2.4} f={INK} /><C x={0} y={-12} r={2.4} f={INK} />
          <P d="M-20 -75H20M-13 -76V-94H13V-76Z" f="#5B6AA5" s={INK} w={3} />
        </At>
        {[[20, 60], [84, 130], [134, 44], [186, 146], [238, 92], [286, 40], [330, 120], [386, 60], [262, 190], [120, 196], [404, 170], [160, 100]].map(([x, y], j) => <C key={x} x={x} y={y} r={2.4 + (j % 3)} f="#FFFFFF" o={0.95} />)}
      </>
    ),
  },
  night_city: {
    // By day it is the hour of sunset: this place is about its lights.
    sky: [['#F7A38F', '#FBC3A6', '#FFE6C4'], ['#17204A', '#3A3A7A', '#A05C98']],
    far: (n) => <Heavens night={n} sun={[104, n ? 58 : 118]} clouds={!n} />,
    back: (n) => {
      const near = n ? '#262A5C' : '#A8658F';
      return (
        <>
          <P d="M-40 180H-10V130H24V156H48V108H60V96H72V108H84V170H116V122H150V160H176V92L192 76L208 92V164H236V134H270V112H300V168H330V126H350V100H384V150H440V300H-40Z" f={n ? '#343672' : '#D98AA0'} />
          <P d="M118 158V128M376 152V118" s={near} w={3} /><C x={118} y={126} r={3.4} f={ART.coral} /><C x={376} y={116} r={3.4} f={ART.coral} />
          {[[-34, 172, 58], [36, 196, 44], [92, 158, 52], [156, 190, 60], [228, 170, 46], [286, 192, 52], [350, 152, 60], [416, 186, 40]].map(([x, y, w], b) => (
            <React.Fragment key={x}>
              <R x={x} y={y} w={w} h={140} r={2} f={near} />
              {[0, 1, 2].map((row) => Array.from({ length: Math.floor((w - 8) / 13) }, (_, j) => ((row * 3 + j * 5 + b * 2) % 4 !== 0
                ? <R key={`${row}${j}`} x={x + 7 + j * 13} y={y + 10 + row * 17} w={7} h={9} r={1.5} f={(j + b + row) % 3 === 2 ? '#8CC9F5' : '#FFDF8C'} o={n ? 0.95 : 0.6} /> : null)))}
            </React.Fragment>
          ))}
        </>
      );
    },
    front: (n) => (
      <>
        <R x={-40} y={238} w={480} h={66} f={n ? '#4A4784' : '#C98AA6'} />
        {[258, 280].map((y) => <P key={y} d={`M-40 ${y}H440`} s={INK} w={1.8} o={0.25} />)}
        {Array.from({ length: 12 }, (_, j) => <P key={j} d={`M${-20 + j * 42} 242V258M${2 + j * 42} 258V280M${-20 + j * 42} 280V300`} s={INK} w={1.8} o={0.25} />)}
        <At x={48} y={228}><P d="M-22 0L-16 -32M22 0L16 -32M0 0V-32" s={INK} w={4} /><P d="M-28 -32H28V-84H-28Z" f={n ? '#7B5E96' : '#E8A07A'} s={INK} /><P d="M-10 -32V-84M10 -32V-84M-28 -44H28M-28 -72H28" s={INK} w={1.8} o={0.5} /><P d="M-33 -84L0 -108L33 -84Z" f={n ? '#5B4681' : '#C9705C'} s={INK} /></At>
        <At x={350} y={184}>
          {n ? <R x={-62} y={-40} w={124} h={72} r={20} f={ART.pinkStrong} o={0.22} /> : null}
          <P d="M-34 46V24M34 46V24" s={INK} w={4} /><R x={-50} y={-28} w={100} h={52} r={10} f="#2E2A5E" s={INK} line={2.4} /><R x={-44} y={-22} w={88} h={40} r={7} s={ART.pinkStrong} line={2.6} />
          <P d="M-26 6C-28 -8 -18 -16 -8 -14C0 -12 2 -8 2 -4L12 -1L2 2C0 12 -8 14 -16 12L-30 14Z" s="#8CE3F5" w={2.8} /><C x={-6} y={-5} r={2} f="#8CE3F5" /><P d="M22 -8L30 0L22 8" s="#FFE28A" w={3} />
        </At>
        <R x={-40} y={226} w={480} h={16} r={4} f={n ? '#66619E' : '#E3A9BC'} s={INK} line={2.4} />
      </>
    ),
  },
  space: {
    sky: [['#5B4FA8', '#8C6FCB', '#E3A3D6'], ['#141636', '#2C2760', '#5A3E8C']],
    far: (n) => (
      <>
        <P d="M-40 150C60 90 160 170 260 110C330 70 390 90 440 60V130C380 150 330 140 270 170C180 214 70 150 -40 210Z" f={n ? '#7A5BC0' : '#FFC9E6'} o={0.28} />
        {STARS.map(([x, y, r]) => <Star key={x} x={x} y={y} r={r * 1.9} />)}
        {[[52, 70], [104, 122], [150, 96], [196, 52], [290, 140], [322, 28], [346, 118], [18, 86], [240, 150], [378, 150]].map(([x, y]) => <C key={x} x={x} y={y} r={1.5} f="#FFFFFF" o={0.85} />)}
      </>
    ),
    back: (n) => (
      <>
        <At x={92} y={84} a={-18}><P d="M-58 4C-58 -7 58 -7 58 4" s="#FFE28A" w={6} o={0.7} /><C x={0} y={0} r={33} f="#FFB37A" s={INK} /><P d="M-29 -9C-10 -3 12 -5 29 -11M-29 8C-10 14 14 12 29 6M-22 -22C-8 -19 10 -20 22 -22" s="#FFD3A8" w={5} /><P d="M-58 4C-54 18 54 18 58 4" s="#FFE28A" w={6} /></At>
        <At x={322} y={74}><C x={0} y={0} r={25} f="#7CC6EE" s={INK} /><P d="M-20 -8C-12 -20 0 -14 -4 -6C-10 2 -4 8 -12 12C-20 8 -24 0 -20 -8ZM6 4C12 -4 22 0 22 6C18 16 8 18 4 12Z" f="#8FD9A0" /><P d="M-14 -14C-10 -18 -6 -19 0 -19" s="#FFFFFF" w={3} o={0.7} /></At>
        <At x={226} y={118} a={38}><P d="M-7 32C-10 44 -3 48 0 56C3 48 10 44 7 32Z" f={ART.orange} s={INK} w={2} /><P d="M-12 12L-24 32L-10 28ZM12 12L24 32L10 28Z" f={ART.coral} s={INK} /><P d="M0 -40C16 -24 16 8 10 32H-10C-16 8 -16 -24 0 -40Z" f="#FFF7EC" s={INK} /><P d="M0 -40C7 -33 11 -26 12.500 -18H-12.500C-11 -26 -7 -33 0 -40Z" f={ART.coral} s={INK} /><C x={0} y={-3} r={6.5} f="#8CC9F5" s={INK} /></At>
        <P d="M-40 216C40 190 120 212 210 200C300 190 370 208 440 194V300H-40Z" f={n ? '#6E629E' : '#B9A4DC'} />
      </>
    ),
    front: (n) => (
      <>
        <P d="M-40 246C60 224 150 242 230 236C310 230 380 244 440 232V300H-40Z" f={n ? '#A29CC6' : '#E6DCF3'} />
        {[[70, 274, 32, 8], [176, 262, 15, 4], [292, 282, 38, 8], [392, 260, 18, 5], [146, 290, 11, 3]].map(([x, y, rx, ry]) => <React.Fragment key={x}><E x={x} y={y} rx={rx} ry={ry} f={n ? '#7E78A8' : '#C4B6DE'} /><P d={`M${x - rx} ${y}A${rx} ${ry} 0 0 1 ${x + rx} ${y}`} s={INK} w={1.8} o={0.35} /></React.Fragment>)}
        <At x={344} y={244}><P d="M0 4V-74" s={INK} w={3.4} /><P d="M0 -74C16 -82 26 -66 46 -74V-42C26 -34 16 -50 0 -42Z" f={ART.pinkStrong} s={INK} /><P d="M14 -52C12 -60 18 -66 24 -64C28 -63 29 -60 29 -58L35 -56L29 -54C28 -49 22 -48 14 -52Z" f="#FFFFFF" /></At>
        <At x={40} y={240}><P d="M-16 6L0 -18L16 6M0 -18V-34" s={INK} w={3.6} /><P d="M-24 -52C-22 -30 -2 -24 14 -34Z" f="#E8EEF6" s={INK} /><P d="M-5 -43L4 -58" s={INK} w={2.6} /><C x={5} y={-60} r={3.6} f={ART.coral} s={INK} w={2} /></At>
      </>
    ),
  },
};

export const isScenery = (value: string | null | undefined): value is Scenery => SCENERIES.includes(value as Scenery);

export type SceneryLayerViewProps = { scenery: Scenery; layer: SceneryLayer; night?: boolean; width: number; height: number };

/** One layer on its own, for custom movement. 'front' and 'back' are transparent where the sky shows. */
export const SceneryLayerView = memo(function SceneryLayerView({ scenery, layer, night = false, width, height }: SceneryLayerViewProps) {
  const id = `sky${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const scene = SCENES[scenery];
  const [top, middle, bottom] = scene.sky[night ? 1 : 0];
  return (
    <Svg width={width} height={height} viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice">
      {layer === 'sky' ? (
        <>
          <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={top} /><Stop offset="0.55" stopColor={middle} /><Stop offset="0.85" stopColor={bottom} /></LinearGradient></Defs>
          <Rect x={0} y={0} width={400} height={300} fill={`url(#${id})`} />
          {scene.far(night)}
        </>
      ) : scene[layer](night)}
    </Svg>
  );
});

export type NestSceneryProps = {
  /** An unknown name shows the rooftop. */
  scenery?: string | null;
  night?: boolean;
  width: number;
  height: number;
  /** -1..1, for example from a drag or a scroll. Near things move more than far ones. Works with the native driver. */
  parallax?: Animated.Value | Animated.AnimatedInterpolation<number>;
  style?: StyleProp<ViewStyle>;
  /** Drawn in front of everything. */
  children?: React.ReactNode;
};

const DEPTH: Record<SceneryLayer, number> = { sky: 0, back: 0.02, front: 0.05 };

/** The background of the nest, drawn 4:3 and cropped to fill. Pip stands on the lowest fifth of it. */
export function NestScenery({ scenery, night = false, width, height, parallax, style, children }: NestSceneryProps) {
  const name = isScenery(scenery) ? scenery : 'rooftop';
  return (
    <View style={[{ width, height, overflow: 'hidden' }, style]}>
      {SCENERY_LAYERS.map((layer) => {
        // Wider than the window by its own movement, so no edge ever shows.
        const shift = parallax ? width * DEPTH[layer] : 0;
        return (
          <Animated.View
            key={layer}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute', left: -shift, top: 0,
              transform: parallax && shift ? [{ translateX: (parallax as Animated.Value).interpolate({ inputRange: [-1, 1], outputRange: [-shift, shift], extrapolate: 'clamp' }) }] : undefined,
            }}
          >
            <SceneryLayerView scenery={name} layer={layer} night={night} width={width + shift * 2} height={height} />
          </Animated.View>
        );
      })}
      {children}
    </View>
  );
}
