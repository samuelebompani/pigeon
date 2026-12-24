import React, { useImperativeHandle, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { CarryItem } from '../art/icons';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';

export type FlourishHandle = { play: (to: { x: number; y: number }, from: { x: number; y: number }) => void };

/**
 * A little letter hops from the composer to the pigeon when a message leaves: half a second along the edge, never
 * over the text for long, never in the way of sending. One at a time; none with reduced motion.
 */
export function Flourish({ onArrive, ref }: { onArrive: () => void; ref: React.Ref<FlourishHandle> }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const [path, setPath] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const busy = useRef(false);
  useImperativeHandle(ref, () => ({
    play: (to, from) => {
      if (reduced || busy.current) return;
      busy.current = true;
      setPath({ from, to });
      progress.setValue(0);
      Animated.timing(progress, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER, isInteraction: false }).start(({ finished }) => {
        busy.current = false;
        setPath(null);
        if (finished) onArrive();
      });
    },
  }), [reduced, progress, onArrive]);
  if (!path) return null;
  const { from, to } = path;
  // Up along the side first, then across to the roof.
  const steps = [0, 0.7, 1];
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 9, overflow: 'hidden' }}>
      <Animated.View
        style={{
          position: 'absolute', left: -13, top: -13,
          opacity: progress.interpolate({ inputRange: [0, 0.12, 0.9, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { translateX: progress.interpolate({ inputRange: steps, outputRange: [from.x, from.x - (from.x - to.x) * 0.25, to.x] }) },
            { translateY: progress.interpolate({ inputRange: steps, outputRange: [from.y, to.y + 26, to.y] }) },
            { rotate: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-14deg', '10deg', '0deg'] }) },
          ],
        }}
      >
        <CarryItem kind="letter" size={26} />
      </Animated.View>
    </View>
  );
}
