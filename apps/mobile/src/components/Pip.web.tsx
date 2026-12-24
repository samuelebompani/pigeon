import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import lottie, { type AnimationItem } from 'lottie-web';
import { pipPartNames, pipStyle, pipWithParts, type PipStyleOptions } from '@pigeon/shared';
import { Lru } from '../art/lru';
import { PipBoundary } from '../art/PipBoundary';
import { PIP_WITH_PARTS } from '../art/pip-meta';
import { usePipPlayback, type Playback } from '../art/pip-playback';
import { PipPoster } from './PipPoster';
import { stageTransform, type PipAnimation, type PipProps } from './pip-types';

export type { PipAnimation, PipProps } from './pip-types';

// Web implementation: the files come from /lottie (apps/mobile/public) when they are needed, so they
// stay out of the JavaScript bundle. Until they arrive, or offline, the still picture is shown.
const files = new Map<string, Promise<unknown>>();
const styled = new Lru<Promise<string>>(8);

function readFile(path: string): Promise<unknown> {
  let pending = files.get(path);
  if (!pending) {
    pending = fetch(`/lottie/${path}.json`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    pending.catch(() => files.delete(path));
    files.set(path, pending);
  }
  return pending;
}

/** The dressed animation as text: lottie-web writes into its data, so each player gets its own copy. */
function dressedPip(lookKey: string, animation: PipAnimation, options: PipStyleOptions): Promise<string> {
  return styled.getOrCreate(lookKey, () => {
    const names = PIP_WITH_PARTS.includes(animation)
      ? pipPartNames(options).filter((name) => animation === 'eat' || !name.startsWith('food_')) : [];
    // An accessory that does not load is left out; Pip still moves.
    const parts = names.map((name) => readFile(`parts/${animation}/${name}`).catch(() => []));
    const result = Promise.all([readFile(`pip-${animation}`), ...parts])
      .then(([base, ...extra]) => JSON.stringify(pipStyle(pipWithParts(base, extra), options)));
    result.catch(() => styled.delete(lookKey));
    return result;
  });
}

export function Pip(props: PipProps) {
  const { style, stage, size = 160, loop = true, speed = 1 } = props;
  const playback = usePipPlayback(props);
  const poster = <PipPoster pose={playback.animation} style={style} stage={stage} size={size} />;
  if (!playback.animated) return poster;
  return (
    <PipBoundary resetKey={playback.lookKey} fallback={poster} onError={playback.fail}>
      <Player playback={playback} stage={stage} size={size} loop={loop} speed={speed} poster={poster} />
    </PipBoundary>
  );
}

type PlayerProps = { playback: Playback; stage: PipProps['stage']; size: number; loop: boolean; speed: number; poster: React.ReactNode };

function Player({ playback, stage, size, loop, speed, poster }: PlayerProps) {
  const { animation, options, lookKey, running } = playback;
  // On react-native-web this ref points at the underlying DOM element.
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const player = useRef<AnimationItem | null>(null);
  const ended = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef({ playback, speed, options });
  useEffect(() => {
    latest.current = { playback, speed, options };
  });

  useEffect(() => {
    let cancelled = false;
    let current: AnimationItem | null = null;
    dressedPip(lookKey, animation, latest.current.options)
      .then((text) => {
        const node = box.current as unknown as Element | null;
        if (cancelled || !node) return;
        node.replaceChildren();
        current = lottie.loadAnimation({
          container: node, renderer: 'svg', loop, autoplay: latest.current.playback.running, animationData: JSON.parse(text),
        });
        current.setSpeed(latest.current.speed);
        ended.current = false;
        current.addEventListener('complete', () => {
          if (ended.current) return;
          ended.current = true;
          latest.current.playback.finish();
        });
        player.current = current;
        setLoaded(true);
      })
      .catch((err) => {
        if (!cancelled) latest.current.playback.fail(err);
      });
    return () => {
      cancelled = true;
      player.current = null;
      // The old frame stays on screen until the next animation is ready.
      const frame = (box.current as unknown as Element | null)?.firstElementChild?.cloneNode(true);
      current?.destroy();
      if (frame) (box.current as unknown as Element | null)?.replaceChildren(frame);
    };
  }, [lookKey, animation, loop]);

  useEffect(() => {
    player.current?.setSpeed(speed);
  }, [speed]);
  useEffect(() => {
    if (!running) player.current?.pause();
    else if (!ended.current) player.current?.play();
  }, [running]);

  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      {loaded ? null : <View style={StyleSheet.absoluteFill}>{poster}</View>}
      <View ref={box} style={{ width: size, height: size, transform: stageTransform(stage, size) }} />
    </View>
  );
}
