import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import LottieView from 'lottie-react-native';
import { PipBoundary } from '../art/PipBoundary';
import { usePipPlayback, type Playback } from '../art/pip-playback';
import { dressedPip } from '../pip-animations';
import { PipPoster } from './PipPoster';
import { stageTransform, type PipProps } from './pip-types';

export type { PipAnimation, PipProps } from './pip-types';

// Native implementation. `Pip.web.tsx` uses lottie-web in the browser.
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
  const view = useRef<LottieView>(null);
  // The still picture covers the moment before the first frame. Later changes reuse the native cache.
  const [loaded, setLoaded] = useState(false);
  const source = dressedPip(lookKey, animation, options);

  // LottieView turns its source into text on every render, so its props must stay the same objects.
  const latest = useRef(playback);
  const ended = useRef(false);
  useEffect(() => {
    latest.current = playback;
  });
  const onFinish = useCallback((cancelled: boolean) => {
    if (cancelled || ended.current) return;
    ended.current = true;
    latest.current.finish();
  }, []);
  useEffect(() => {
    ended.current = false;
  }, [lookKey, loop]);
  const onFailure = useCallback((error: string) => latest.current.fail(error), []);
  const onLoaded = useCallback(() => setLoaded(true), []);

  const wasRunning = useRef(true);
  useEffect(() => {
    if (running === wasRunning.current) return;
    wasRunning.current = running;
    if (!running) view.current?.pause();
    else if (!ended.current) view.current?.resume();
  }, [running]);

  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      {loaded ? null : <View style={StyleSheet.absoluteFill}>{poster}</View>}
      <View style={{ width: size, height: size, transform: stageTransform(stage, size), opacity: loaded ? 1 : 0 }}>
        <LottieView
          key={`${lookKey}|${loop}`}
          ref={view}
          source={source as never}
          autoPlay
          loop={loop}
          speed={speed}
          onAnimationFinish={onFinish}
          onAnimationFailure={onFailure}
          onAnimationLoaded={onLoaded}
          resizeMode="contain"
          style={fill}
        />
      </View>
    </View>
  );
}

const fill = { width: '100%', height: '100%' } as const;
