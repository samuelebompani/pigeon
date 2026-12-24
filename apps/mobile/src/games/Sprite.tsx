import React, { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Animated } from 'react-native';
import type { SpriteHandle, SpriteProps } from './sprite-types';

export type { SpriteHandle, SpriteProps } from './sprite-types';

/**
 * Something a game moves on every frame. Phones: the values live on the native side from the start, so setting
 * them neither renders React nor lays anything out. The web has its own version.
 */
export function Sprite({ ref, style, children }: SpriteProps) {
  const [x, y, rotate, flip] = useRef([new Animated.Value(-999), new Animated.Value(-999), new Animated.Value(0), new Animated.Value(1)]).current;
  const last = useRef({ rotate: 0, flip: 1 });
  useEffect(() => {
    // An empty native animation moves the four values over; from then on setValue goes straight to them.
    for (const [value, toValue] of [[x, -999], [y, -999], [rotate, 0], [flip, 1]] as const) {
      Animated.timing(value, { toValue, duration: 0, useNativeDriver: true, isInteraction: false }).start();
    }
  }, [x, y, rotate, flip]);
  useImperativeHandle(ref, (): SpriteHandle => ({
    move: (nextX, nextY, nextRotate = 0, nextFlip = 1) => {
      x.setValue(nextX);
      y.setValue(nextY);
      if (nextRotate !== last.current.rotate) rotate.setValue(nextRotate);
      if (nextFlip !== last.current.flip) flip.setValue(nextFlip);
      last.current = { rotate: nextRotate, flip: nextFlip };
    },
  }), [x, y, rotate, flip]);
  const transform = useMemo(() => [
    { translateX: x }, { translateY: y }, { rotate: rotate.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) }, { scaleX: flip },
  ], [x, y, rotate, flip]);
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, transform }, style]}>{children}</Animated.View>;
}
