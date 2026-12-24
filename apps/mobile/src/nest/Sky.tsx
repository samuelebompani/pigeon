import React, { memo, useEffect, useId, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ART, C, Cloud, Star } from '../art/kit';
import { seededRng } from '../games/rng';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import type { DayPart } from './life';

export const SKY: Record<DayPart | 'space', [string, string, string]> = {
  dawn: ['#A9C4F0', '#FFD0D9', '#FFEBD2'],
  day: ['#79BFF2', '#B5DFF8', '#E8F6FD'],
  dusk: ['#6A63B8', '#F09AAE', '#FFD3A8'],
  night: ['#171C3D', '#2A3162', '#4B4C85'],
  space: ['#0D0B26', '#221A4D', '#43307A'],
};

/** The air behind the scenery: colour of the hour, sun or moon, stars, clouds that drift by. */
export const Sky = memo(function Sky({ part, width, height, space = false, moving = true }: {
  part: DayPart; width: number; height: number; space?: boolean; moving?: boolean;
}) {
  const [top, middle, bottom] = SKY[space ? 'space' : part];
  const id = `sky${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const dark = space || part === 'night';
  const stars = useMemo(() => {
    const rng = seededRng(77);
    return Array.from({ length: space ? 46 : 26 }, () => ({ x: rng() * width, y: rng() * height * 0.62, r: 1.6 + rng() * 3.4, o: 0.4 + rng() * 0.6 }));
  }, [width, height, space]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} /><Stop offset="0.55" stopColor={middle} /><Stop offset="1" stopColor={bottom} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id})`} />
        {dark ? stars.map((s, i) => <Star key={i} x={s.x} y={s.y} r={s.r} o={s.o} />) : null}
        {space ? null : part === 'night' ? (
          <><C x={width * 0.8} y={height * 0.27} r={40} f="#FFF3C4" o={0.12} /><C x={width * 0.8} y={height * 0.27} r={24} f="#FFF3C4" /><C x={width * 0.8 - 7} y={height * 0.27 - 5} r={4} f="#EBD99A" /><C x={width * 0.8 + 7} y={height * 0.27 + 7} r={5.5} f="#EBD99A" /></>
        ) : (
          <><C x={width * 0.8} y={height * (part === 'day' ? 0.24 : 0.42)} r={46} f="#FFFFFF" o={0.22} /><C x={width * 0.8} y={height * (part === 'day' ? 0.24 : 0.42)} r={27} f={part === 'day' ? ART.yellow : '#FFB37A'} /></>
        )}
      </Svg>
      {space ? null : (
        <>
          <Drift y={height * 0.13} k={0.95} o={dark ? 0.14 : 0.85} width={width} ms={96000} start={0.15} moving={moving} />
          <Drift y={height * 0.27} k={0.6} o={dark ? 0.1 : 0.7} width={width} ms={138000} start={0.52} moving={moving} />
        </>
      )}
    </View>
  );
});

function Drift({ y, k, o, width, ms, start, moving }: { y: number; k: number; o: number; width: number; ms: number; start: number; moving: boolean }) {
  const x = useRef(new Animated.Value(start)).current;
  const reduced = useReducedMotion();
  const still = reduced || !moving;
  useEffect(() => {
    if (still) return undefined;
    let stopped = false;
    const from = (at: number) => {
      x.setValue(at);
      Animated.timing(x, { toValue: 1, duration: ms * (1 - at), easing: Easing.linear, useNativeDriver: NATIVE_DRIVER, isInteraction: false })
        .start(({ finished }) => { if (finished && !stopped) from(0); });
    };
    from(start);
    return () => {
      stopped = true;
      x.stopAnimation();
    };
  }, [x, ms, start, still]);
  const size = 90 * k;
  return (
    <Animated.View style={{ position: 'absolute', top: y, left: 0, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-size * 1.4, width + size * 0.4] }) }] }}>
      <Svg width={size} height={size * 0.5} viewBox="-44 -22 88 40"><Cloud x={0} y={0} o={o} /></Svg>
    </Animated.View>
  );
}
