import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { Pip } from '../components/Pip';
import { haptic } from '../haptics';
import { useI18n } from '../i18n';
import { Backdrop } from '../nest/Backdrop';
import { Fx, type FxHandle } from '../nest/Fx';
import { Sky } from '../nest/Sky';
import { displayName } from '../data/model';
import { Dizzy, FallingArt } from './art';
import { CRUMBS_SECONDS, CRUMBS_WIDTH, itemX, newCrumbs, stepCrumbs, type CrumbEvent, type CrumbKind, type CrumbsInput, type CrumbsState } from './crumbs';
import { useKeys, type GameFieldProps } from './field';
import { ScoreHud, TimeHud } from './Hud';
import { signal } from './signal';
import { Sprite, type SpriteHandle } from './Sprite';
import { SpriteLayer, type LayerHandle } from './SpriteLayer';
import { useGameLoop } from './useGameLoop';

const ITEM = 42;
const BIRD = 118;
/** Ground under the feet, in points. */
const GROUND = 54;

export function CrumbsGame({ seed, width, height, topInset, running, style, stage, scenery, night, label, rivals, onOver }: GameFieldProps) {
  const { t } = useI18n();
  // On a wide window the food falls in a column in the middle, so nobody has to run across a whole desk.
  const fieldWidth = Math.min(width, Math.max(320, height * 0.78));
  const left = (width - fieldWidth) / 2;
  const scale = fieldWidth / CRUMBS_WIDTH;
  const floor = height - GROUND;
  const game = useRef<CrumbsState | null>(null);
  game.current ??= newCrumbs(seed, floor / scale);
  const input = useRef<CrumbsInput>({ target: null, direction: 0 }).current;
  const score = useMemo(() => signal(0), []);
  const seconds = useMemo(() => signal(CRUMBS_SECONDS), []);
  const [moving, setMoving] = useState(false);
  const [dizzy, setDizzy] = useState(false);
  const bird = useRef<SpriteHandle>(null);
  const items = useRef<LayerHandle<CrumbKind>>(null);
  const fx = useRef<FxHandle>(null);
  const still = useRef(0);
  const passed = useRef(new Set<number>());

  const happen = useCallback((event: CrumbEvent, state: CrumbsState) => {
    if (event.type === 'spawn') {
      const item = state.items.find((i) => i.id === event.id);
      if (item) items.current?.add(item.id, item.kind);
    } else if (event.type === 'gone') items.current?.remove(event.id);
    else if (event.type === 'catch') {
      items.current?.remove(event.id);
      score.set(state.score);
      fx.current?.burst({ x: left + event.x * scale, y: event.y * scale - 26, text: `+${event.points}` });
      if (event.kind === 'gold') fx.current?.burst({ x: left + event.x * scale, y: event.y * scale, kind: 'star', count: 6, spread: 50 });
      haptic(event.kind === 'gold' ? 'success' : 'select');
      const rival = rivals.find((r) => r.score > 0 && r.score < state.score && !passed.current.has(r.user.id));
      if (rival) {
        passed.current.add(rival.user.id);
        fx.current?.burst({ x: width / 2, y: height * 0.34, text: t('games.passed', { who: displayName(rival.user) }) });
      }
    } else if (event.type === 'bump') {
      items.current?.remove(event.id);
      score.set(state.score);
      fx.current?.burst({ x: left + event.x * scale, y: event.y * scale - 26, text: event.lost ? `−${event.lost}` : 'coo?!' });
      setDizzy(true);
      haptic('error');
    } else if (event.type === 'streak') {
      fx.current?.burst({ x: width / 2, y: height * 0.4, text: t('games.combo', { n: event.multiplier }) });
      fx.current?.burst({ x: width / 2, y: height * 0.4, kind: 'star', count: 7, spread: 70 });
      haptic('success');
    } else if (event.type === 'over') onOver({ score: state.score, finished: true });
  }, [score, left, scale, rivals, width, height, t, onOver]);

  const draw = useCallback(() => {
    const state = game.current;
    if (!state) return;
    for (const item of state.items) {
      items.current?.move(item.id, left + itemX(item) * scale - (ITEM * scale) / 2, item.y * scale - (ITEM * scale) / 2, item.age * item.spin);
    }
    const wobble = state.bird.stun > 0 ? Math.sin(state.time * 34) * 9 : 0;
    // The feet stand at 92% of the drawing.
    bird.current?.move(left + state.bird.x * scale - (BIRD * scale) / 2, floor - BIRD * scale * 0.92, wobble, state.bird.dir);
    seconds.set(Math.max(0, Math.ceil(CRUMBS_SECONDS - state.time)));
    // The legs stop a moment after the pigeon, so a slow finger does not make them stutter.
    still.current = state.bird.moving ? 0 : still.current + 1;
    if (state.bird.moving !== moving && (state.bird.moving || still.current > 8)) setMoving(state.bird.moving);
    if (dizzy && state.bird.stun === 0) setDizzy(false);
  }, [left, scale, floor, seconds, moving, dizzy]);

  useGameLoop(running, (dt) => {
    const state = game.current;
    if (state) for (const event of stepCrumbs(state, input, dt)) happen(event, state);
  }, draw);
  // The first picture, before the start.
  useEffect(draw, [draw]);

  const keys = useRef({ left: false, right: false }).current;
  useKeys(running, (key, down) => {
    const side = key === 'ArrowLeft' || key === 'a' || key === 'A' ? 'left' : key === 'ArrowRight' || key === 'd' || key === 'D' ? 'right' : null;
    if (!side) return false;
    keys[side] = down;
    input.direction = keys.left === keys.right ? 0 : keys.left ? -1 : 1;
    input.target = null;
    return true;
  });

  const origin = useRef(0);
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const aim = useRef((pageX: number) => undefined as void);
  aim.current = (pageX) => { input.target = (pageX - origin.current - left) / scale; };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, g) => aim.current(g.x0),
    onPanResponderMove: (_, g) => aim.current(g.moveX),
  }), []);
  // A mouse steers without pressing.
  const pointer = Platform.OS === 'web' ? { onPointerMove: (event: { nativeEvent: { clientX: number } }) => aim.current(event.nativeEvent.clientX) } : null;

  const birdSize = BIRD * scale;
  return (
    <View
      ref={box}
      {...pan.panHandlers}
      {...(pointer as object)}
      onLayout={() => box.current?.measureInWindow((x) => { origin.current = x || 0; })}
      accessible={false}
      accessibilityLabel={label}
      style={[{ width, height, overflow: 'hidden' }, Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as ViewStyle) : null]}
    >
      <Sky part={night ? 'night' : 'day'} width={width} height={height} space={scenery === 'space'} moving={false} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}><Backdrop scenery={scenery} layer="far" width={width} height={height} night={night} /></View>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}><Backdrop scenery={scenery} layer="near" width={width} height={height} night={night} /></View>
      {/* A veil, so the falling things stand out from the houses. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: night ? 'rgba(18, 20, 52, 0.34)' : 'rgba(255, 255, 255, 0.34)' }]} />
      {/* The sides of a wide window are out of play. */}
      {left > 20 ? [0, left + fieldWidth].map((x) => <View key={x} pointerEvents="none" style={{ position: 'absolute', left: x, top: 0, bottom: 0, width: left, backgroundColor: 'rgba(44, 53, 80, 0.2)' }} />) : null}
      <SpriteLayer ref={items} draw={(kind) => <FallingArt kind={kind} size={ITEM * scale} />} />
      <Sprite ref={bird}>
        <Pip animation="walk" size={birdSize} style={style} stage={stage} priority={50} paused={!moving || !running} speed={1.7} />
        {dizzy ? <View style={{ position: 'absolute', top: birdSize * 0.06, left: birdSize * 0.44 }}><Dizzy size={birdSize * 0.5} /></View> : null}
      </Sprite>
      <Fx ref={fx} />
      <View pointerEvents="none" style={[styles.hud, { top: topInset }]}><TimeHud seconds={seconds} /><ScoreHud score={score} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The pause button of the frame around the game sits on the left.
  hud: { position: 'absolute', left: 70, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
