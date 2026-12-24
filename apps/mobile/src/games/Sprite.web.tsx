import React, { useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';
import type { SpriteHandle, SpriteProps } from './sprite-types';

export type { SpriteHandle, SpriteProps } from './sprite-types';

/** Web: writes the transform straight to the page, so React does nothing while the game runs. */
export function Sprite({ ref, style, children }: SpriteProps) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  useImperativeHandle(ref, (): SpriteHandle => ({
    move: (x, y, rotate = 0, scaleX = 1) => {
      const node = box.current as unknown as HTMLElement | null;
      if (node) node.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${rotate.toFixed(1)}deg) scaleX(${scaleX})`;
    },
  }), []);
  return <View ref={box} pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, willChange: 'transform', transform: 'translate3d(-999px, 0, 0)' } as object, style]}>{children}</View>;
}
