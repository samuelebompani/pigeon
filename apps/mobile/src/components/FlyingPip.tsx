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

/** Random pause between casual flights: roughly 22–62 seconds. */
function nextFlightDelay(): number {
  return 22000 + Math.random() * 40000;
}

/**
 * Pip occasionally flies across the chat messages. Purely decorative:
 * it never intercepts touches. Bump `trigger` to launch an immediate flight.
 */
export function FlyingPip({
  active,
  style,
  trigger = 0,
}: {
  active: boolean;
  style?: Partial<PigeonStyle> | null;
  trigger?: number;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const areaRef = useRef({ width: 0, height: 0 });
  const [dir, setDir] = useState<1 | -1>(1);
  const [lane, setLane] = useState(0.48);
  const [area, setArea] = useState({ width: 0, height: 0 });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    areaRef.current = { width, height };
    setArea((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  };

  useEffect(() => {
    if (!active) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      progress.stopAnimation();
      progress.setValue(0);
      return;
    }
    let cancelled = false;

    const schedule = (delay: number) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (cancelled) return;
        // Don't distract while typing and wait until the chat area has been measured.
        if (Keyboard.isVisible() || areaRef.current.width <= 0) {
          schedule(2500);
          return;
        }
        setDir(Math.random() < 0.5 ? 1 : -1);
        setLane(0.34 + Math.random() * 0.28);
        progress.setValue(0);
        Animated.timing(progress, {
          toValue: 1,
          duration: 4200 + Math.random() * 2400,
          easing: Easing.linear,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (cancelled || !finished) return;
          schedule(nextFlightDelay());
        });
      }, delay);
    };

    schedule(trigger > 0 ? 120 : 5000 + Math.random() * 7000);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
      progress.stopAnimation();
      progress.setValue(0);
    };
  }, [active, trigger, progress]);

  const fromX = dir === 1 ? -PIP_SIZE : area.width + PIP_SIZE;
  const toX = dir === 1 ? area.width + PIP_SIZE : -PIP_SIZE;
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [fromX, toX],
    extrapolate: 'clamp',
  });
  const h = Math.max(120, area.height);
  const translateY = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [h * (lane + 0.08), h * (lane - 0.07), h * (lane + 0.04), h * (lane - 0.09), h * (lane - 0.02)],
    extrapolate: 'clamp',
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.05, 0.95, 1],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View pointerEvents="none" style={styles.overlay} onLayout={onLayout}>
      {active && area.width > 0 ? (
        <Animated.View style={[styles.pip, { opacity, transform: [{ translateX }, { translateY }] }]}>
          <View style={{ transform: [{ scaleX: dir === -1 ? -1 : 1 }] }}>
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
    top: 0,
    left: 0,
  },
});
