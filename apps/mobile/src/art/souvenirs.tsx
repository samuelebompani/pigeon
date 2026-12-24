import React from 'react';
import Svg from 'react-native-svg';
import type { Souvenir } from '@pigeon/shared';
import { ART, At, C, E, heart, P, R } from './kit';

const INK = ART.ink;

// Each keepsake is drawn on a 64 x 64 canvas.
const DRAWINGS: Record<Souvenir, () => React.ReactNode> = {
  button: () => (
    <>
      <C x={32} y={33} r={22} f="#FF9DB8" s={INK} />
      <C x={32} y={32} r={15.5} f="#FFC9D6" s="#D9688A" w={2} />
      {[[27, 27], [37, 27], [27, 37], [37, 37]].map(([x, y]) => <C key={`${x}${y}`} x={x} y={y} r={2.7} f={INK} />)}
      <P d="M27 27L37 37M37 27L27 37" s={ART.cream} w={2} />
      <P d="M15 26C17 19 22 15 28 14" s="#FFFFFF" w={2.4} o={0.7} />
    </>
  ),
  feather: () => (
    <>
      <P d="M16 50C10 34 18 14 48 9C53 30 42 47 22 47Z" f="#8E99B4" s={INK} />
      <P d="M20 41C24 41 30 43 34 43C42 38 47 30 48.500 20C40 30 30 36 20 41Z" f="#6FC2A2" o={0.75} />
      <P d="M18 31C24 24 32 17 46 12C38 22 28 30 19 38Z" f="#C7CEDE" o={0.8} />
      <P d="M12 56C18 44 28 30 43 16" s={INK} w={2.4} />
      <P d="M24 38L17 34M31 30L25 24M29 43L30 35M37 36L38 27" s={INK} w={1.8} />
    </>
  ),
  ticket: () => (
    <At x={32} y={32} a={-14}>
      <P d="M-25 -14H25V-5C19 -5 19 5 25 5V14H-25V5C-19 5 -19 -5 -25 -5Z" f="#FFE29A" s={INK} />
      <P d="M11 -13V13" s="#C98A2E" w={2} />
      <P d="M-15 -5H4M-15 1H4M-15 7H-4" s="#C98A2E" w={2.2} />
      <C x={17.500} y={0} r={2.4} f={ART.coral} />
    </At>
  ),
  shell: () => (
    <>
      <P d="M32 54C22 54 8 40 10 27C12 15 22 10 32 10C42 10 52 15 54 27C56 40 42 54 32 54Z" f="#FFD9C2" s={INK} />
      <P d="M32 52V13M29 51C22 40 19 28 21 14M35 51C42 40 45 28 43 14M26 51C16 42 12 34 12 24M38 51C48 42 52 34 52 24" s="#E8916F" w={2.2} />
      <P d="M24 52C26 58 38 58 40 52C36 49 28 49 24 52Z" f="#F5B08F" s={INK} w={2.2} />
      <P d="M16 24C18 18 22 15 26 14" s="#FFFFFF" w={2.4} o={0.75} />
    </>
  ),
  marble: () => (
    <>
      <E x={32} y={55} rx={16} ry={3} f={INK} o={0.16} />
      <C x={32} y={31} r={21} f="#8CC9F5" s={INK} />
      <P d="M15 38C22 26 32 42 40 30C45 23 50 24 52 27C53 36 48 46 38 50C28 50 19 47 15 38Z" f="#6D5BD0" o={0.85} />
      <P d="M14 30C22 20 30 34 40 22C44 18 48 19 50 22" s="#FFD45C" w={4} />
      <P d="M19 21C22 17 26 15 30 14.500" s="#FFFFFF" w={3.4} />
      <C x={18} y={27} r={1.8} f="#FFFFFF" />
    </>
  ),
  key: () => (
    <At x={32} y={32} a={-42}>
      <P d="M-4 -3.500H25V3.500H22V10H16.500V3.500H13V8H7.500V3.500H-4Z" f="#F6BE3B" s={INK} />
      <C x={-13} y={0} r={12} f="#F6BE3B" s={INK} />
      <C x={-13} y={0} r={5} f="#F2F5F9" s={INK} w={2.2} />
      <P d="M-21 -4C-19 -7.500 -16 -9 -13 -9" s="#FFF3C4" w={2.2} />
    </At>
  ),
  leaf: () => (
    <>
      <P d="M14 48C6 26 24 8 52 10C56 36 40 56 18 48Z" f="#8FCB7E" s={INK} />
      <P d="M18 45C12 30 26 14 48 13C38 20 26 32 18 45Z" f="#B8E3A0" />
      <P d="M9 56C16 44 28 30 44 19M25 36L24 26M33 28L33 20M27 40L37 41M35 32L44 32" s={INK} w={2.2} />
    </>
  ),
  coin: () => (
    <>
      <C x={34} y={34} r={21} f="#D99A2B" s={INK} />
      <C x={31} y={31} r={21} f="#FFD45C" s={INK} />
      <C x={31} y={31} r={15} s="#D99A2B" w={2} />
      <P d="M24 36C22 28 27 22 33 23C37 24 38 27 38 29L42 30.500L38 32C37 37 34 40 28 39L22 41Z" f="#E8AE36" s="#B97C17" w={1.8} />
      <C x={34} y={28} r={1.6} f={INK} />
      <P d="M16 26C18 20 22 16 27 15" s="#FFFFFF" w={2.4} o={0.85} />
    </>
  ),
  bottle_cap: () => {
    const teeth = Array.from({ length: 16 }, (_, j) => {
      const a = (j * Math.PI) / 8;
      return <C key={j} x={32 + 20 * Math.cos(a)} y={32 + 20 * Math.sin(a)} r={4.4} f="#DB4650" s={INK} w={2.4} />;
    });
    return (
      <>
        {teeth}
        <C x={32} y={32} r={20.500} f="#DB4650" />
        <C x={32} y={32} r={14.500} f="#FFF7EC" s="#A92E3A" w={2} />
        <At x={32} y={33.500} k={0.86}><P d={heart} f="#DB4650" /></At>
        <P d="M16 26C18 20 22 16 27 14.500" s="#FFFFFF" w={2.2} o={0.7} />
      </>
    );
  },
  ribbon: () => (
    <>
      <P d="M27 33L15 55L25 51L30 57L35 36Z" f="#F0709A" s={INK} />
      <P d="M37 33L49 55L39 51L34 57L29 36Z" f="#FF8FB0" s={INK} />
      <P d="M31 27C24 12 8 12 8 24C8 36 24 36 31 29Z" f="#FF8FB0" s={INK} />
      <P d="M33 27C40 12 56 12 56 24C56 36 40 36 33 29Z" f="#FF8FB0" s={INK} />
      <P d="M14 24C16 20 21 20 26 25M50 24C48 20 43 20 38 25" s="#C94B78" w={2} />
      <R x={26.500} y={21.500} w={11} h={13} r={4.5} f="#FFB3C9" s={INK} line={2.4} />
    </>
  ),
  acorn: () => (
    <>
      <P d="M16 28C16 44 25 53 32 57C39 53 48 44 48 28Z" f="#D79A5B" s={INK} />
      <P d="M21 32C22 41 26 47 30 50" s="#F3CB9A" w={3} />
      <P d="M10 28C10 16 20 11 32 11C44 11 54 16 54 28C54 31 51 32 48 32H16C13 32 10 31 10 28Z" f="#8A5A3A" s={INK} />
      <P d="M18 25L23 19M27 27L33 17M37 27L43 19M46 27L49 23M23 27L18 20M32 26L27 17M41 26L37 17" s="#B98258" w={1.8} />
      <P d="M32 11C32 8 34 6 37 5" s={INK} w={4.4} />
    </>
  ),
  postage_stamp: () => (
      <At x={32} y={32} a={6}>
        <At x={-32} y={-32}>
          {[0, 1, 2, 3, 4, 5].flatMap((j) => [[14 + j * 7.200, 10], [14 + j * 7.200, 54], [12, 13 + j * 7.600], [52, 13 + j * 7.600]]).map(([x, y], j) => (
            <C key={j} x={x} y={y} r={3.5} f="#FFFFFF" s={INK} w={2.4} />
          ))}
          <R x={12} y={10} w={40} h={44} f="#FFFFFF" />
          <R x={17} y={14} w={30} h={36} r={2} f="#8CC9F5" />
          <P d="M17 42C25 34 33 40 47 34V48C47 49.500 46.500 50 45 50H19C17.500 50 17 49.500 17 48Z" f="#9ADCC4" />
          <P d="M23 36C22 27 27 20 33 21C37 22 38 25 38 27L43 29L38 31C37 38 34 42 28 42Z" f="#8E99B4" s={INK} w={2} />
          <C x={33.500} y={26.500} r={2.6} f="#F59F36" /><C x={33.500} y={26.500} r={1.5} f={INK} />
        </At>
      </At>
  ),
};

export type SouvenirArtProps = { kind: Souvenir; size?: number; /** Not found yet: a grey shadow of it. */ locked?: boolean };

export function SouvenirArt({ kind, size = 48, locked = false }: SouvenirArtProps) {
  const draw = DRAWINGS[kind] ?? DRAWINGS.feather;
  return <Svg width={size} height={size} viewBox="0 0 64 64" opacity={locked ? 0.22 : 1}>{draw()}</Svg>;
}

