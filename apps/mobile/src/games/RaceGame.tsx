import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { Pip } from '../components/Pip';
import { displayName } from '../data/model';
import { haptic } from '../haptics';
import { useI18n } from '../i18n';
import { Fx, type FxHandle } from '../nest/Fx';
import { PartArt } from '../nest/PartArt';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import { CITY_TILE, CityFar, CitySky, CityStreet, FinishArt, GateArt } from './art';
import { useKeys, type GameFieldProps } from './field';
import { FeatherHud, ScoreHud } from './Hud';
import {
  flap, GATE_WIDTH, newRace, RACE_BIRD_X, RACE_FEATHERS, RACE_FLOOR, RACE_HEIGHT, RACE_METRES, raceScore, stepRace, type RaceEvent, type RaceGate, type RaceState,
} from './race';
import { signal } from './signal';
import { Sprite, type SpriteHandle } from './Sprite';
import { SpriteLayer, type LayerHandle } from './SpriteLayer';
import { useGameLoop } from './useGameLoop';

const BIRD = 92;
const SNACK = 38;
const FAR_HEIGHT = 340;

export function RaceGame({ seed, width, height, topInset, running, style, stage, night, label, rivals, onOver }: GameFieldProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const scale = height / RACE_HEIGHT;
  const game = useRef<RaceState | null>(null);
  game.current ??= newRace(seed, width / scale);
  const score = useMemo(() => signal(0), []);
  const feathers = useMemo(() => signal(RACE_FEATHERS), []);
  const [safe, setSafe] = useState(false);
  const bird = useRef<SpriteHandle>(null);
  const far = useRef<SpriteHandle>(null);
  const street = useRef<SpriteHandle>(null);
  const finish = useRef<SpriteHandle>(null);
  const gates = useRef<LayerHandle<RaceGate>>(null);
  const snacks = useRef<LayerHandle<string>>(null);
  const fx = useRef<FxHandle>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const tilt = useRef(0);
  const frame = useRef(0);
  const passed = useRef(new Set<number>());

  const happen = useCallback((event: RaceEvent, state: RaceState) => {
    if (event.type === 'gate') {
      const gate = state.gates.find((g) => g.id === event.id);
      if (gate) gates.current?.add(gate.id, gate);
    } else if (event.type === 'gateGone') gates.current?.remove(event.id);
    else if (event.type === 'snack') snacks.current?.add(event.id, 'snack');
    else if (event.type === 'snackGone') snacks.current?.remove(event.id);
    else if (event.type === 'eat') {
      snacks.current?.remove(event.id);
      fx.current?.burst({ x: event.x * scale, y: event.y * scale - 20, text: event.points ? `+${event.points}` : 'gnam!' });
      haptic('select');
    } else if (event.type === 'hit') {
      feathers.set(event.feathers);
      setSafe(true);
      fx.current?.burst({ x: RACE_BIRD_X * scale, y: state.bird.y * scale, kind: 'star', count: 7, spread: 60 });
      haptic('error');
      if (!reduced) {
        shake.setValue(1);
        Animated.spring(shake, { toValue: 0, friction: 3, tension: 220, useNativeDriver: NATIVE_DRIVER }).start();
      }
    } else if (event.type === 'over') {
      score.set(raceScore(state));
      if (event.finished) {
        fx.current?.burst({ x: width / 2, y: height * 0.4, kind: 'confetti', count: 36, spread: width / 7 });
        haptic('success');
      }
      onOver({ score: raceScore(state), finished: event.finished });
    }
  }, [scale, feathers, reduced, shake, score, width, height, onOver]);

  const tile = CITY_TILE * scale;
  const draw = useCallback(() => {
    const state = game.current;
    if (!state) return;
    for (const gate of state.gates) gates.current?.move(gate.id, (gate.x - GATE_WIDTH / 2 - 14) * scale, 0);
    for (const snack of state.snacks) snacks.current?.move(snack.id, (snack.x - SNACK / 2) * scale, (snack.y - SNACK / 2 + Math.sin(state.time * 4 + snack.id) * 4) * scale);
    // Nose up on a flap, down in a dive, always a little late.
    const wanted = Math.max(-24, Math.min(38, state.bird.vy * 0.075));
    tilt.current += (wanted - tilt.current) * 0.18;
    bird.current?.move((RACE_BIRD_X - BIRD * 0.5) * scale, (state.bird.y - BIRD * 0.55) * scale, tilt.current);
    far.current?.move(-((state.distance * 0.22 * scale) % tile), 0);
    street.current?.move(-((state.distance * scale) % tile), 0);
    finish.current?.move((RACE_BIRD_X + RACE_METRES * 10 - state.distance) * scale, 0);
    frame.current += 1;
    // Six times a second is enough for a number that never stops.
    if (frame.current % 10 === 0) {
      const now = raceScore(state);
      score.set(now);
      const rival = rivals.find((r) => r.score > 0 && r.score < now && !passed.current.has(r.user.id));
      if (rival) {
        passed.current.add(rival.user.id);
        fx.current?.burst({ x: width / 2, y: height * 0.24, text: t('games.passed', { who: displayName(rival.user) }) });
      }
    }
    if (safe && state.bird.safe === 0) setSafe(false);
  }, [scale, tile, score, rivals, safe, width, height, t]);

  useGameLoop(running, (dt) => {
    const state = game.current;
    if (state) for (const event of stepRace(state, dt)) happen(event, state);
  }, draw);
  useEffect(draw, [draw]);

  const beat = useCallback(() => {
    if (!running || !game.current) return;
    flap(game.current);
    haptic('tap');
  }, [running]);
  // The countdown ends with a wing beat, so nobody starts by falling.
  useEffect(() => {
    if (running && game.current?.time === 0) flap(game.current);
  }, [running]);
  useKeys(running, (key, down) => {
    if (key !== ' ' && key !== 'ArrowUp' && key !== 'w' && key !== 'W') return false;
    if (down && !held.current) beat();
    held.current = down;
    return true;
  });
  const held = useRef(false);

  const copies = Array.from({ length: Math.ceil(width / tile) + 1 }, (_, i) => i);
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderGrant={beat}
      accessibilityLabel={label}
      style={[{ width, height, overflow: 'hidden' }, Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none', cursor: 'pointer' } as ViewStyle) : null]}
    >
      <CitySky width={width} height={height} night={night} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-9, 9] }) }] }]}>
        <Sprite ref={far} style={{ top: (RACE_FLOOR - FAR_HEIGHT) * scale, flexDirection: 'row' }}>
          {copies.map((i) => <View key={i} style={{ width: tile }}><CityFar height={FAR_HEIGHT} scale={scale} night={night} /></View>)}
        </Sprite>
        <Sprite ref={finish}><FinishArt height={RACE_FLOOR * scale} /></Sprite>
        <SpriteLayer ref={gates} draw={(gate) => (
          <View style={{ transform: [{ scale }], transformOrigin: 'top left', width: GATE_WIDTH + 28, height: RACE_FLOOR }}>
            <GateArt look={gate.look} width={GATE_WIDTH} top={gate.gapY - gate.gap / 2} bottom={gate.gapY + gate.gap / 2} height={RACE_FLOOR} night={night} />
          </View>
        )} />
        <SpriteLayer ref={snacks} draw={() => <PartArt part={`food_${style.food}`} size={SNACK * scale} />} />
        <Sprite ref={street} style={{ top: RACE_FLOOR * scale, flexDirection: 'row' }}>
          {copies.map((i) => <View key={i} style={{ width: tile }}><CityStreet height={RACE_HEIGHT - RACE_FLOOR} scale={scale} night={night} /></View>)}
        </Sprite>
        <Sprite ref={bird}>
          <View style={{ opacity: safe ? 0.55 : 1 }}>
            <Pip animation="fly" size={BIRD * scale} style={style} stage={stage} priority={50} paused={!running} speed={2.1} />
          </View>
        </Sprite>
      </Animated.View>
      <Fx ref={fx} />
      <View pointerEvents="none" style={[styles.hud, { top: topInset }]}><FeatherHud feathers={feathers} total={RACE_FEATHERS} /><ScoreHud score={score} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  hud: { position: 'absolute', left: 70, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
