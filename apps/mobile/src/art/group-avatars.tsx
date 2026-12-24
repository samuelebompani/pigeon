import React, { memo } from 'react';
import { View } from 'react-native';
import Svg from 'react-native-svg';
import { ART, At, C, E, heart, P, R, Star } from './kit';

export const GROUP_AVATARS = ['flock', 'bread', 'pizza', 'coffee', 'ball', 'music', 'book', 'suitcase', 'house', 'game', 'party', 'plant'] as const;
export type GroupAvatarId = (typeof GROUP_AVATARS)[number];

const INK = ART.ink;

/** A small face of Pip, 24 wide. */
const Face = ({ x, y, k = 1, f = ART.slate }: { x: number; y: number; k?: number; f?: string }) => (
  <At x={x} y={y} k={k}>
    <P d="M0 -14C9 -14 13 -7 12.500 1C12 8 13 12 16 20H-16C-13 12 -12 8 -12.500 1C-13 -7 -9 -14 0 -14Z" f={f} s={INK} />
    {[-5.6, 5.6].map((e) => <React.Fragment key={e}><C x={e} y={-1.500} r={4.4} f={ART.orange} /><C x={e} y={-1.500} r={3.4} f="#1B1D2B" /><C x={e + 1.200} y={-2.900} r={1.3} f="#FFFFFF" /></React.Fragment>)}
    <C x={-8} y={5} r={2.4} f={ART.pinkStrong} o={0.8} /><C x={8} y={5} r={2.4} f={ART.pinkStrong} o={0.8} />
    <P d="M-2 2H2L0 6Z" f="#45414D" s="#45414D" w={1} />
  </At>
);

// 64 x 64, safe inside a circle.
const DRAWINGS: Record<GroupAvatarId, [background: string, draw: () => React.ReactNode]> = {
  flock: [ART.pink, () => <><Face x={16} y={27} k={0.74} f="#B9A4DC" /><Face x={48} y={27} k={0.74} f="#8FC9B0" /><P d="M-4 42H68V70H-4Z" f={ART.wood} s={INK} /><Face x={32} y={39} k={1.02} /></>],
  bread: [ART.mint, () => (
    <><At x={32} y={33} a={-28}><P d="M-20 -7C-24 -2 -22 8 -14 8H14C22 8 24 -2 20 -7C14 -13 -14 -13 -20 -7Z" f="#E5A35C" s={INK} /><P d="M-11 -9L-7 0M-2 -10L2 -1M7 -10L11 -1" s="#FFE1B0" w={3.4} /></At><C x={17} y={49} r={2.4} f="#E5A35C" s={INK} w={1.4} /><C x={26} y={53} r={2} f="#E5A35C" s={INK} w={1.4} /><C x={50} y={45} r={2.2} f="#E5A35C" s={INK} w={1.4} /></>
  )],
  pizza: ['#FFE1B8', () => (
    <><P d="M13 21C25 12 41 12 52 21L32 54Z" f="#FFD45C" s={INK} /><P d="M11 22C24 11 42 11 53 22" s={INK} w={8.500} /><P d="M11 22C24 11 42 11 53 22" s="#D98A45" w={4.200} /><C x={27} y={28} r={3.8} f={ART.coral} s={INK} w={1.6} /><C x={39} y={30} r={3.4} f={ART.coral} s={INK} w={1.6} /><C x={32} y={41} r={3.2} f={ART.coral} s={INK} w={1.6} /></>
  )],
  coffee: [ART.sky, () => (
    <><P d="M45 30C55 28 55 42 43 42" s={INK} w={6.500} /><P d="M45 30C55 28 55 42 43 42" s="#FFFFFF" w={2.4} /><P d="M15 26H46V38C46 48 40 51 34 51H27C21 51 15 48 15 38Z" f="#FFFFFF" s={INK} /><E x={30.500} y={26} rx={15.500} ry={4.500} f={ART.woodDark} s={INK} /><P d="M24 18C21 14 27 13 24 9M36 18C33 14 39 13 36 9" s="#FFFFFF" w={2.8} /><At x={30.500} y={39} k={0.6}><P d={heart} f={ART.pinkStrong} /></At></>
  )],
  ball: ['#BFE6B8', () => (
    <><E x={32} y={52} rx={16} ry={3} f={INK} o={0.2} /><C x={32} y={32} r={19} f="#FFFFFF" s={INK} /><P d="M32 24L40 30L37 39H27L24 30Z" f={INK} s={INK} /><P d="M32 24V14M40 30L49 26M37 39L43 47M27 39L21 47M24 30L15 26" s={INK} /><P d="M26 14L32 18L38 14ZM50 25L47 33L51 37ZM14 25L17 33L13 37Z" f={INK} s={INK} w={1} /></>
  )],
  music: ['#CFC4F3', () => (
    <><P d="M25 44V19L47 14V39" s={INK} w={7.500} /><P d="M25 44V19L47 14V39" s={ART.violet} w={3} /><P d="M25 24L47 19" s={INK} w={4} /><E x={19.500} y={45} rx={7} ry={5.500} f={ART.violet} s={INK} /><E x={41.500} y={40} rx={7} ry={5.500} f={ART.violet} s={INK} /><Star x={15} y={22} r={5} color="#FFF3C4" /><Star x={52} y={50} r={4} color="#FFF3C4" /></>
  )],
  book: ['#FFD2C2', () => (
    <><P d="M10 19V49C18 45 26 46 32 51C38 46 46 45 54 49V19Z" f={ART.coral} s={INK} /><P d="M32 23C26 17 18 16 13 18V44C20 42 27 43 32 47C37 43 44 42 51 44V18C46 16 38 17 32 23Z" f={ART.cream} s={INK} /><P d="M32 23V47M18 25C22 24.500 25 26 27 27.500M18 32C22 31.500 25 33 27 34.500M46 25C42 24.500 39 26 37 27.500M46 32C42 31.500 39 33 37 34.500" s={INK} w={2} /></>
  )],
  suitcase: [ART.skySoft, () => (
    <><P d="M25 20V14H39V20" s={INK} w={5.500} /><R x={12} y={20} w={40} h={29} r={5} f="#F0A35E" s={INK} line={2.4} /><P d="M20 20V49M44 20V49" s={ART.woodDark} w={3.4} /><At x={32} y={35} k={0.75}><P d={heart} f="#FFFFFF" s={INK} w={2} /></At><P d="M18 51V52M46 51V52" s={INK} w={5} /></>
  )],
  house: [ART.mint, () => (
    <><P d="M16 32V51H48V32" f={ART.cream} s={INK} /><P d="M43 18V12H48V24" f="#E8916F" s={INK} /><P d="M10 33L32 13L54 33Z" f={ART.coral} s={INK} /><C x={32} y={26} r={3.4} f={ART.skySoft} s={INK} w={2} /><P d="M27 51V41C27 35 37 35 37 41V51Z" f={ART.wood} s={INK} /></>
  )],
  game: ['#D3E0FA', () => (
    <><P d="M20 22H44C53 22 57 33 56 43C55 51 47 51 43 45L40 41H24L21 45C17 51 9 51 8 43C7 33 11 22 20 22Z" f="#7B78D8" s={INK} /><P d="M22 27V37M17 32H27" s="#FFFFFF" w={3.4} /><C x={40} y={35} r={2.8} f={ART.yellow} /><C x={46} y={29} r={2.8} f={ART.pinkStrong} /><P d="M32 22V15" s={INK} w={3} /></>
  )],
  party: ['#FFE28A', () => (
    <><P d="M14 52L23 25L41 43Z" f={ART.pinkStrong} s={INK} /><P d="M20 34L32 46M17 43L23 49" s="#FFFFFF" w={3} /><P d="M33 26C32 20 36 18 34 12M40 34C46 34 47 29 53 31M38 28C42 22 46 23 48 17" s={ART.violetDeep} w={3} /><C x={25} y={15} r={2.6} f={ART.coral} /><C x={52} y={42} r={2.6} f={ART.blue} /><C x={43} y={12} r={2.2} f={ART.mintDeep} /><Star x={54} y={22} r={5} color="#FFFFFF" /></>
  )],
  plant: ['#FFDCE5', () => (
    <><P d="M32 38C32 28 31 22 33 14" s={ART.leafDeep} w={3.4} /><P d="M32 30C20 32 14 24 15 16C25 15 32 21 32 30ZM33 25C32 15 39 9 48 10C49 19 43 26 33 25Z" f={ART.leaf} s={INK} /><P d="M21 40H43L40 54H24Z" f="#E08A5F" s={INK} /><R x={18} y={36} w={28} h={7} r={2.4} f="#EE9F73" s={INK} line={2.4} /></>
  )],
};

/** Always the same picture for the same group, before someone chooses one. */
export function groupAvatarFor(id: number | string): GroupAvatarId {
  const sum = [...String(id)].reduce((total, letter) => (total * 31 + letter.charCodeAt(0)) >>> 0, 7);
  return GROUP_AVATARS[sum % GROUP_AVATARS.length];
}

export type GroupAvatarArtProps = { id: GroupAvatarId; size?: number; /** Default: a circle. */ radius?: number };

export const GroupAvatarArt = memo(function GroupAvatarArt({ id, size = 48, radius = size / 2 }: GroupAvatarArtProps) {
  const [background, draw] = DRAWINGS[id] ?? DRAWINGS.flock;
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: background }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">{draw()}</Svg>
    </View>
  );
});
