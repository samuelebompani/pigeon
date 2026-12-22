import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import type { PigeonStyle } from '@pigeon/shared';
import { Pip } from './Pip';

const PIP_SIZE = 64;
/** Same visual size as the perched Pip in PigeonBar (butter-smooth takeoff/landing). */
export const PERCH_PIP_SIZE = 40;
const START_SCALE = PERCH_PIP_SIZE / PIP_SIZE;
const FLIGHT_KEYS = [0, 0.16, 0.42, 0.68, 0.88, 1] as const;

export type PerchRect = { x: number; y: number; width: number; height: number };

/** Random pause between casual flights: roughly 22–62 seconds. */
function nextFlightDelay(): number {
  return 22000 + Math.random() * 40000;
}

/**
 * Pip leaves its perch in the chat header, flies around the messages and lands
 * back exactly where it started. Purely decorative: it never intercepts touches.
 * Bump `trigger` to launch an immediate flight.
 */
export function FlyingPip({
  active,
  style,
  trigger = 0,
  origin,
  onFlyingChange,
}: {
  active: boolean;
  style?: Partial<PigeonStyle> | null;
  trigger?: number;
  origin?: PerchRect | null;
  onFlyingChange?: (flying: boolean) => void;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const areaRef = useRef({ width: 0, height: 0 });
  const originRef = useRef<PerchRect | null>(null);
  originRef.current = origin ?? null;
  const onFlyingChangeRef = useRef(onFlyingChange);
  onFlyingChangeRef.current = onFlyingChange;

  const [area, setArea] = useState({ width: 0, height: 0 });
  const [flying, setFlying] = useState(false);
  const [facing, setFacing] = useState<1 | -1>(1);
  const [flight, setFlight] = useState({
    baseX: 0,
    baseY: 0,
    dx: [0, 0, 0, 0, 0, 0],
    dy: [0, 0, 0, 0, 0, 0],
  });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    areaRef.current = { width, height };
    setArea((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  };

  useEffect(() => {
    if (!active) {
      if (timer.current) clearTimeout(timer.current);
      if (flipTimer.current) clearTimeout(flipTimer.current);
      timer.current = null;
      flipTimer.current = null;
      progress.stopAnimation();
      progress.setValue(0);
      setFlying(false);
      onFlyingChangeRef.current?.(false);
      return;
    }
    let cancelled = false;
    let wasFlying = false;

    const stopFlip = () => {
      if (flipTimer.current) clearTimeout(flipTimer.current);
      flipTimer.current = null;
    };

    const schedule = (delay: number) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (cancelled) return;
        // Don't distract while typing and wait until the chat area and perch are measured.
        const perch = originRef.current;
        const box = areaRef.current;
        if (Keyboard.isVisible() || box.width <= 0 || box.height <= 0 || !perch) {
          schedule(2500);
          return;
        }

        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const ox = perch.x + perch.width / 2 - PIP_SIZE / 2;
        const oy = perch.y + perch.height / 2 - PIP_SIZE / 2;
        const maxX = Math.max(4, box.width - PIP_SIZE - 4);
        const maxY = Math.max(4, box.height - PIP_SIZE - 8);
        const clampX = (x: number) => Math.min(Math.max(x, 4), maxX);
        const clampY = (y: number) => Math.min(Math.max(y, 4), maxY);

        const farX = dir === 1 ? box.width * (0.58 + Math.random() * 0.26) : box.width * (0.16 + Math.random() * 0.26);
        const backX = dir === 1 ? box.width * (0.24 + Math.random() * 0.24) : box.width * (0.52 + Math.random() * 0.24);
        const midY = clampY(oy + 90 + Math.random() * Math.max(40, box.height * 0.28));
        const lowY = clampY(oy + 130 + Math.random() * Math.max(60, box.height * 0.45));

        const p1x = clampX(ox + dir * 22);
        const p1y = clampY(oy - 8);
        const p2x = clampX(farX - PIP_SIZE / 2);
        const p2y = midY;
        const p3x = clampX(backX - PIP_SIZE / 2);
        const p3y = lowY;
        const p4x = clampX(ox + dir * 18);
        const p4y = clampY(oy - 6);

        setFlight({
          baseX: ox,
          baseY: oy,
          dx: [0, p1x - ox, p2x - ox, p3x - ox, p4x - ox, 0],
          dy: [0, p1y - oy, p2y - oy, p3y - oy, p4y - oy, 0],
        });
        setFacing(dir);
        setFlying(true);
        wasFlying = true;
        onFlyingChangeRef.current?.(true);
        progress.setValue(0);
        const duration = 4600 + Math.random() * 2400;
        // Turn around for the flight home.
        stopFlip();
        flipTimer.current = setTimeout(() => {
          if (!cancelled) setFacing(dir === 1 ? -1 : 1);
        }, duration * 0.66);
        Animated.timing(progress, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (cancelled || !finished) return;
          stopFlip();
          wasFlying = false;
          setFlying(false);
          onFlyingChangeRef.current?.(false);
          schedule(nextFlightDelay());
        });
      }, delay);
    };

    schedule(trigger > 0 ? 120 : 5000 + Math.random() * 7000);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
      stopFlip();
      progress.stopAnimation();
      progress.setValue(0);
      setFlying(false);
      if (wasFlying) {
        onFlyingChangeRef.current?.(false);
      }
    };
  }, [active, trigger, progress]);

  const translateX = progress.interpolate({
    inputRange: FLIGHT_KEYS,
    outputRange: flight.dx,
    extrapolate: 'clamp',
  });
  const translateY = progress.interpolate({
    inputRange: FLIGHT_KEYS,
    outputRange: flight.dy,
    extrapolate: 'clamp',
  });
  const scale = progress.interpolate({
    inputRange: [0, 0.14, 0.86, 1],
    outputRange: [START_SCALE, 1, 1, START_SCALE],
    extrapolate: 'clamp',
  });

  return (
    <View pointerEvents="none" style={styles.overlay} onLayout={onLayout}>
      {active && flying && area.width > 0 ? (
        <Animated.View
          style={[
            styles.pip,
            {
              left: flight.baseX,
              top: flight.baseY,
              transform: [{ translateX }, { translateY }, { scale }],
            },
          ]}
        >
          <View style={{ transform: [{ scaleX: facing === -1 ? -1 : 1 }] }}>
            <Pip animation="fly" size={PIP_SIZE} style={style} />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 5,
  },
  pip: {
    position: 'absolute',
  },
});
