import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import lottie, { type AnimationItem } from 'lottie-web';
import { pipStyle, type PigeonAnimation } from '@pigeon/shared';
import type { PipProps } from './pip-types';

// Web implementation: animations are fetched on demand from /lottie/*.json
// (served from apps/mobile/public) instead of being bundled into the JS,
// which keeps the web bundle small. Parsed JSON is cached for the session.
const animationCache = new Map<string, Promise<unknown>>();

function loadAnimationData(name: PigeonAnimation): Promise<unknown> {
  let pending = animationCache.get(name);
  if (!pending) {
    pending = fetch(`/lottie/pip-${name}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        animationCache.delete(name);
        throw err;
      });
    animationCache.set(name, pending);
  }
  return pending;
}

export function Pip({ animation = 'idle', style, size = 160, loop = true, speed = 1, onDone }: PipProps) {
  // On react-native-web this ref points at the underlying DOM element.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const containerRef = useRef<any>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const [rawAnimation, setRawAnimation] = useState<unknown | null>(null);
  const styleKey = JSON.stringify(style ?? {});

  useEffect(() => {
    let cancelled = false;
    loadAnimationData(animation)
      .then((data) => {
        if (!cancelled) setRawAnimation(data);
      })
      .catch((err) => console.warn('[Pip] could not load animation', animation, err));
    return () => {
      cancelled = true;
    };
  }, [animation]);

  const data = useMemo(
    () => (rawAnimation ? pipStyle(rawAnimation, style ?? {}) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawAnimation, styleKey],
  );

  useEffect(() => {
    const node = containerRef.current as unknown as Element | null;
    if (!node || !data) return;
    let anim: AnimationItem | null = null;
    try {
      anim = lottie.loadAnimation({
        container: node,
        renderer: 'svg',
        loop,
        autoplay: true,
        animationData: data,
      });
      anim.setSpeed(speed);
      if (!loop) {
        anim.addEventListener('complete', () => onDoneRef.current?.());
      }
    } catch (err) {
      console.warn('[Pip] lottie failed', err);
    }
    return () => {
      try {
        anim?.destroy();
      } catch {
        // ignore
      }
    };
  }, [data, loop, speed]);

  return <View ref={containerRef} style={{ width: size, height: size }} pointerEvents="none" />;
}
