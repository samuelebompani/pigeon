import { useEffect, useRef, useState } from 'react';
import { pipOutfit, type PigeonStyle, type PipStyleOptions } from '@pigeon/shared';
import type { PipAnimation, PipProps } from '../components/pip-types';
import { useAppVisible } from '../lifecycle';
import { useReducedMotion } from '../ui/hooks';
import { usePipBudget } from './pip-budget';
import { PIP_DURATION_MS } from './pip-meta';

/** Unknown names (a sticker from a newer version) fall back to the resting pigeon. */
export function knownAnimation(animation: string | null | undefined): PipAnimation {
  return animation && animation in PIP_DURATION_MS ? (animation as PipAnimation) : 'idle';
}

/** Only what this animation really uses, so equal looks share one cache entry. */
export function pipOptions(animation: PipAnimation, style: Partial<PigeonStyle> | null | undefined, stage: PipProps['stage']): PipStyleOptions {
  return {
    color: style?.color ?? 'grigio',
    eyes: style?.eyes ?? null,
    food: animation === 'eat' ? style?.food || 'panettone' : undefined,
    accessories: pipOutfit(style?.accessories ?? []),
    stage: stage && stage !== 'adult' ? stage : null,
  };
}

export type Playback = {
  animation: PipAnimation;
  options: PipStyleOptions;
  /** Same animation and look, same key. */
  lookKey: string;
  /** Mount the player. Otherwise show the poster. */
  animated: boolean;
  running: boolean;
  finish: () => void;
  fail: (reason: unknown) => void;
};

/** Everything the native and the web Pip have in common. */
export function usePipPlayback(props: PipProps): Playback {
  const { loop = true, speed = 1, still = false, priority = 0, paused = false } = props;
  const animation = knownAnimation(props.animation);
  const options = pipOptions(animation, props.style, props.stage);
  const lookKey = `${animation}|${JSON.stringify(options)}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const visible = useAppVisible();
  const animated = usePipBudget(!still && !reduced && failedKey !== lookKey, priority);

  const onDone = useRef(props.onDone);
  useEffect(() => {
    onDone.current = props.onDone;
  });

  // Callers wait for onDone to go on with their story, so a poster must "end" as well.
  const waits = !loop && !animated && visible && !paused;
  useEffect(() => {
    if (!waits) return undefined;
    const timer = setTimeout(() => onDone.current?.(), PIP_DURATION_MS[animation] / Math.max(0.1, speed));
    return () => clearTimeout(timer);
  }, [waits, lookKey, animation, speed]);

  return {
    animation,
    options,
    lookKey,
    animated,
    running: visible && !paused,
    finish: () => onDone.current?.(),
    fail: (reason) => {
      console.warn('[Pip] showing the still picture:', animation, (reason as Error)?.message ?? reason);
      setFailedKey(lookKey);
    },
  };
}
