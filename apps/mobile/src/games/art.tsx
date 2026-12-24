// Things that fall from the sky, and the city of the Gran Premio.
import React, { memo, useId } from 'react';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ART, At, C, Cloud, E, P, R, Star } from '../art/kit';
import type { CrumbKind } from './crumbs';

const INK = ART.ink;

const FALLING: Record<CrumbKind, () => React.ReactNode> = {
  crumb: () => (
    <>
      <P d="M18 32C15 22 24 16 32 19C42 15 51 23 47 32C50 42 41 49 33 46C24 50 14 42 18 32Z" f="#E8B66B" s={INK} w={3} />
      <C x={27} y={29} r={2.4} f="#B97C2F" /><C x={38} y={36} r={2.4} f="#B97C2F" /><C x={30} y={40} r={1.8} f="#B97C2F" />
      <P d="M24 24C27 21 31 21 34 22" s="#FFE7BD" w={3} />
    </>
  ),
  bread: () => (
    <>
      <P d="M12 27C8 14 20 10 32 11C44 10 56 14 52 27C51 30 49 31 48 31V49C48 52 46 53 44 53H20C18 53 16 52 16 49V31C15 31 13 30 12 27Z" f="#C98A44" s={INK} w={3} />
      <P d="M17 26C15 18 23 15 32 16C41 15 49 18 47 26C46 28 44 28 43 28V47H21V28C20 28 18 28 17 26Z" f="#FFE6B8" />
      <C x={28} y={27} r={1.8} f="#E3B36C" /><C x={37} y={34} r={2.2} f="#E3B36C" /><C x={28} y={40} r={1.6} f="#E3B36C" />
    </>
  ),
  croissant: () => (
    <At x={32} y={33} a={-14}>
      <P d="M-27 10C-28 -4 -14 -18 0 -18C14 -18 28 -4 27 10C27 15 19 15 17 10C13 3 7 0 0 0C-7 0 -13 3 -17 10C-19 15 -27 15 -27 10Z" f="#E7A24C" s={INK} w={3} />
      <P d="M-9 -16C-8 -9 -7 -4 -6 0M9 -16C8 -9 7 -4 6 0M-20 -7C-17 -3 -14 1 -13 4M20 -7C17 -3 14 1 13 4" s="#A9641F" w={2.6} />
      <P d="M-12 -12C-8 -14 -4 -15 0 -15" s="#FFDDA0" w={3} />
    </At>
  ),
  gold: () => (
    <>
      <C x={32} y={32} r={28} f="#FFE58A" o={0.45} />
      <P d="M32 8L38.500 23L55 25L42.500 35.500L46.500 52L32 43L17.500 52L21.500 35.500L9 25L25.500 23Z" f={ART.yellow} s={INK} w={3} />
      <P d="M27 25L31 16" s="#FFFFFF" w={3} />
    </>
  ),
  sock: () => (
    <>
      <P d="M23 9H43V33C43 37 41 39 38 41L25 52C19 57 10 50 14 43C16 39 23 36 23 32Z" f={ART.violet} s={INK} w={3} />
      <P d="M23 9H43V17H23Z" f="#EDE3FA" s={INK} w={3} />
      <P d="M23 23H43M23 29H42" s="#EDE3FA" w={3} />
      <P d="M17 40L26 50" s={ART.violetDeep} w={2.4} />
    </>
  ),
  clock: () => (
    <>
      <P d="M12 22C6 14 14 6 22 11ZM52 22C58 14 50 6 42 11Z" f={ART.coral} s={INK} w={3} />
      <P d="M20 50L15 57M44 50L49 57" s={INK} w={4} />
      <C x={32} y={33} r={21} f={ART.red} s={INK} w={3} />
      <C x={32} y={33} r={15} f="#FFFFFF" s={INK} w={2.4} />
      <P d="M32 24V33L39 37" s={INK} w={3} />
    </>
  ),
  boot: () => (
    <>
      <P d="M20 8H40V32C40 35 43 36 48 38C55 40 57 45 56 51H20Z" f="#5E9B7A" s={INK} w={3} />
      <P d="M18 48H58V55H18Z" f="#38465E" s={INK} w={3} />
      <P d="M20 8H40V16H20Z" f="#86C3A0" s={INK} w={3} />
      <P d="M27 21V38" s="#A9DDBF" w={3} />
    </>
  ),
};

export const FallingArt = memo(function FallingArt({ kind, size }: { kind: CrumbKind; size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 64 64">{FALLING[kind]()}</Svg>;
});

/** A flight feather, one per life. */
export const Feather = memo(function Feather({ on, size = 24 }: { on: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" opacity={on ? 1 : 0.3}>
      <P d="M16 50C10 34 18 14 48 9C53 30 42 47 22 47Z" f={on ? ART.pinkStrong : '#FFFFFF'} s={INK} w={4} />
      <P d="M12 56C18 44 28 30 43 16" s={INK} w={3.4} />
    </Svg>
  );
});

// --- The city ------------------------------------------------------------------------------------------------
const WALLS = ['#FFC9D6', '#FCE3AE', '#FFD6BC', '#BFE3F5', '#D9CDF3', '#C9EAD9'];
const NIGHT_WALLS = ['#6E5A8C', '#6B6A8E', '#76607F', '#4E6A93', '#5F5794', '#4F7383'];
const ROOFS = ['#E3795F', '#D9684F', '#C46B8C', '#6C8FC0'];

/** One gate: a house below, a race banner above. Drawn once, then only moved. */
export const GateArt = memo(function GateArt({ look, width, top, bottom, height, night }: {
  look: number; width: number; top: number; bottom: number; height: number; night: boolean;
}) {
  const wall = (night ? NIGHT_WALLS : WALLS)[look % 6];
  const roof = ROOFS[(look >> 2) % 4];
  const houseHeight = height - bottom;
  const w = width + 28;
  const windows = [];
  for (let y = bottom + 58; y < height - 34; y += 46) windows.push(y);
  const banner = [ART.pinkStrong, ART.sky, ART.mintDeep, ART.yellow][(look >> 3) % 4];
  return (
    <Svg width={w} height={height} viewBox={`-14 0 ${w} ${height}`}>
      {/* Banner */}
      <P d={`M0 0H${width}V${top - 26}L${width / 2} ${top}L0 ${top - 26}Z`} f={banner} s={INK} w={3} />
      <P d={`M10 0V${top - 30}M${width - 10} 0V${top - 30}`} s="#FFFFFF" w={3} o={0.7} />
      {top > 96 ? (
        <At x={width / 2} y={top - 62}>
          <R x={-17} y={-17} w={34} h={34} r={4} f="#FFFFFF" s={INK} line={2.4} />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => i % 2 === 0).map((i) => <R key={i} x={-15 + (i % 3) * 10} y={-15 + Math.floor(i / 3) * 10} w={10} h={10} f={INK} />)}
        </At>
      ) : null}
      {/* House */}
      <R x={0} y={bottom + 26} w={width} h={houseHeight} f={wall} s={INK} line={3} />
      <P d={`M-11 ${bottom + 32}L${width * 0.16} ${bottom + 2}H${width * 0.84}L${width + 11} ${bottom + 32}Z`} f={roof} s={INK} w={3} />
      <P d={`M4 ${bottom + 18}H${width - 4}`} s="#FFFFFF" w={2.4} o={0.45} />
      {windows.map((y, i) => (
        <React.Fragment key={y}>
          {[13, width - 31].map((x, j) => {
            const lit = night && (look >> (i + j)) % 3 !== 0;
            return <R key={x} x={x} y={y - 12} w={18} h={24} r={4} f={lit ? '#FFE08A' : night ? '#39406B' : '#8FB4D6'} s={INK} line={2.4} />;
          })}
        </React.Fragment>
      ))}
    </Svg>
  );
});

export const CITY_TILE = 480;

/** Repeats every CITY_TILE units, so two copies side by side scroll for ever. */
export const CityFar = memo(function CityFar({ height, scale, night }: { height: number; scale: number; night: boolean }) {
  const back = night ? '#3C416F' : '#CBDDF0';
  const front = night ? '#4C4E82' : '#B4CCE6';
  return (
    <Svg width={CITY_TILE * scale + 1} height={height * scale} viewBox={`0 0 ${CITY_TILE} ${height}`} preserveAspectRatio="none">
      <P d={`M0 ${height}V${height - 190}H40V${height - 240}L58 ${height - 262}L76 ${height - 240}V${height - 190}H130V${height - 215}H190V${height - 170}H236V${height - 280}L250 ${height - 318}L264 ${height - 280}V${height - 170}H330V${height - 226}C330 ${height - 262} 396 ${height - 262} 396 ${height - 226}V${height - 180}H${CITY_TILE}V${height}Z`} f={back} />
      <P d={`M0 ${height}V${height - 116}L34 ${height - 140}L68 ${height - 116}V${height - 96}H112V${height - 150}H168V${height - 110}L204 ${height - 134}L240 ${height - 110}V${height - 90}H300V${height - 142}H356V${height - 104}H400L440 ${height - 130}L${CITY_TILE} ${height - 104}V${height}Z`} f={front} />
    </Svg>
  );
});

export const CityStreet = memo(function CityStreet({ height, scale, night }: { height: number; scale: number; night: boolean }) {
  return (
    <Svg width={CITY_TILE * scale + 1} height={height * scale} viewBox={`0 0 ${CITY_TILE} ${height}`} preserveAspectRatio="none">
      <R x={0} y={0} w={CITY_TILE} h={height} f={night ? '#4A4870' : '#D8C3A5'} />
      <R x={0} y={0} w={CITY_TILE} h={9} f={night ? '#6A678F' : '#F0E0C6'} />
      <P d={`M0 1.500H${CITY_TILE}`} s={INK} w={3} />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => <R key={i} x={i * 40 + (i % 2) * 8} y={17 + (i % 3) * 6} w={20} h={5} r={2.5} f={INK} o={0.14} />)}
    </Svg>
  );
});

export const CitySky = memo(function CitySky({ width, height, night }: { width: number; height: number; night: boolean }) {
  const id = `race${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [top, bottom] = night ? ['#1B2048', '#6A5FA0'] : ['#7CC3F4', '#FFEFE6'];
  return (
    <Svg width={width} height={height}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={top} /><Stop offset="1" stopColor={bottom} /></LinearGradient></Defs>
      <Rect width={width} height={height} fill={`url(#${id})`} />
      {night ? [0.1, 0.24, 0.37, 0.52, 0.66, 0.8, 0.93].map((x, i) => <Star key={x} x={width * x} y={height * (0.08 + ((i * 7) % 5) * 0.06)} r={3 + (i % 3)} />) : null}
      <C x={width * 0.8} y={height * 0.17} r={26} f={night ? '#FFF3C4' : ART.yellow} />
      <Cloud x={width * 0.28} y={height * 0.2} k={0.9} o={night ? 0.14 : 0.85} />
      <Cloud x={width * 0.64} y={height * 0.33} k={0.6} o={night ? 0.1 : 0.7} />
    </Svg>
  );
});

/** Finish line across the sky. */
export const FinishArt = memo(function FinishArt({ height }: { height: number }) {
  const rows = Math.ceil(height / 16);
  return (
    <Svg width={36} height={height}>
      <R x={0} y={0} w={32} h={height} f="#FFFFFF" />
      {Array.from({ length: rows }, (_, i) => <R key={i} x={(i % 2) * 16} y={i * 16} w={16} h={16} f={INK} />)}
      <P d={`M1.500 0V${height}M31.500 0V${height}`} s={INK} w={3} />
    </Svg>
  );
});

export const Dizzy = memo(function Dizzy({ size }: { size: number }) {
  return (
    <Svg width={size} height={size * 0.5} viewBox="0 0 100 50">
      <E x={50} y={25} rx={40} ry={12} s={ART.yellow} w={2.4} o={0.7} />
      <Star x={14} y={20} r={10} color={ART.yellow} /><Star x={52} y={36} r={11} color={ART.pinkStrong} /><Star x={86} y={18} r={9} color={ART.yellow} />
    </Svg>
  );
});
