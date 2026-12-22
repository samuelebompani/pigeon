import React, { useMemo } from 'react';
import LottieView from 'lottie-react-native';
import { pipStyle } from '@pigeon/shared';
import { PIP_ANIMATIONS } from '../pip-animations';
import type { PipProps } from './pip-types';

// Native implementation. `Pip.web.tsx` uses lottie-react in the browser.
export function Pip({ animation = 'idle', style, size = 160, loop = true, speed = 1, onDone }: PipProps) {
  const styleKey = JSON.stringify(style ?? {});
  const source = useMemo(
    () => pipStyle(PIP_ANIMATIONS[animation] ?? PIP_ANIMATIONS.idle, style ?? {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [animation, styleKey],
  );
  return (
    <LottieView
      key={`${animation}|${styleKey}|${loop ? 'loop' : 'once'}|${speed}`}
      source={source as never}
      autoPlay
      loop={loop}
      speed={speed}
      onAnimationFinish={onDone}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}
