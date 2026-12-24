import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import {
  behaviourProfile, FULL_LINES, hungerBand, PET_LINES, pickFedPhrase, pickLine, pickSpeechPhrase, pigeonVoice, POKE_LINES, type PigeonAnimation, type PigeonState, type PigeonStyle,
} from '@pigeon/shared';
import { ART } from '../art/kit';
import { Pip } from '../components/Pip';
import { haptic } from '../haptics';
import { useI18n } from '../i18n';
import { useAppVisible } from '../lifecycle';
import { fonts, useTheme } from '../theme';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import { Backdrop } from './Backdrop';
import { Fx, type FxHandle } from './Fx';
import { dayPart, nextMoment, PetMeter, type DayPart } from './life';
import { PartArt } from './PartArt';
import { Sky } from './Sky';

const EAT_MS = 4300;
const FOOD = 52;
const PLATE = 76;
/** Where the feet stand, as a share of the height. */
const FEET = 0.9;

export type SceneHandle = {
  /** The other person did something: the pigeon reacts here too. */
  react: (kind: 'pet' | 'feed', caption?: string) => void;
  celebrate: () => void;
  fly: () => void;
  say: (text: string) => void;
  floatText: (text: string) => void;
};

export type NestSceneProps = {
  pigeon: PigeonState;
  /** The look shown now, which can be ahead of the server while dressing. */
  style: PigeonStyle;
  scenery: string;
  width: number;
  height: number;
  active: boolean;
  /** Room taken by the header at the top. */
  topInset: number;
  onPet: () => void;
  onFeed: () => void;
  /** Without the plate, for the dressing room. */
  quiet?: boolean;
  /** For the parallax while the page scrolls. */
  scrollY?: Animated.Value;
  ref?: React.Ref<SceneHandle>;
};

/** Low sun colours the houses too. */
const TINT: Partial<Record<DayPart, string>> = { dawn: 'rgba(255, 170, 190, 0.16)', dusk: 'rgba(110, 60, 140, 0.24)' };

const noSelect = (Platform.OS === 'web' ? { userSelect: 'none', touchAction: 'none', cursor: 'grab' } : {}) as ViewStyle;

/** Browsers: Enter and Space do what a tap does, once however long the key is held. */
const onKeys = (run: () => void) => (Platform.OS === 'web' ? {
  tabIndex: 0 as const,
  onKeyDown: (event: { nativeEvent: { key: string; repeat?: boolean }; preventDefault: () => void }) => {
    const { key, repeat } = event.nativeEvent;
    if (key !== 'Enter' && key !== ' ') return;
    event.preventDefault();
    if (!repeat) run();
  },
} : null);

export function useDayPart(): DayPart {
  const [part, setPart] = useState(() => dayPart(new Date().getHours()));
  useEffect(() => {
    const timer = setInterval(() => setPart(dayPart(new Date().getHours())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return part;
}

/** The place where the pigeon lives: it wanders, gets petted and gets fed here. */
export function NestScene({
  pigeon, style, scenery, width, height, active, topInset, onPet, onFeed, quiet = false, scrollY, ref,
}: NestSceneProps) {
  const { t, tx } = useI18n();
  const { colors, scheme } = useTheme();
  const part = useDayPart();
  const reduced = useReducedMotion();
  const visible = useAppVisible();
  const awake = active && visible;
  const name = pigeon.name ?? t('avatar.pigeon');
  const band = hungerBand(pigeon.hunger);
  const profile = useMemo(() => behaviourProfile(pigeon.personality, pigeon.stage), [pigeon.personality, pigeon.stage]);
  const night = part === 'night' || scenery === 'space' || scenery === 'night_city';

  // --- Where things are -------------------------------------------------------------------------
  const size = Math.round(Math.max(150, Math.min(quiet ? 230 : 310, height * (quiet ? 0.66 : 0.6), width * 0.64)));
  // In the drawings the feet stand at about 92% of the square.
  const birdTop = height * FEET - size * 0.915;
  const free = Math.max(0, Math.min(width - size * 0.92, 460));
  const left = (width - size) / 2;
  const x = useRef(new Animated.Value(0)).current;
  const xNow = useRef(0);
  const jump = useRef(new Animated.Value(0)).current;
  const lean = useRef(new Animated.Value(0)).current;
  const fx = useRef<FxHandle>(null);

  // --- What it is doing -------------------------------------------------------------------------
  const [animation, setAnimation] = useState<PigeonAnimation>('idle');
  const [facing, setFacing] = useState<1 | -1>(1);
  const [speech, setSpeech] = useState<{ text: string; key: number } | null>(null);
  const facingRef = useRef<1 | -1>(1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyUntil = useRef(0);
  const latest = useRef({ mood: { personality: pigeon.personality, stage: pigeon.stage, band, part }, free, profile });
  latest.current = { mood: { personality: pigeon.personality, stage: pigeon.stage, band, part }, free, profile };

  const say = useCallback((text: string, ms = 2900) => {
    setSpeech({ text, key: Date.now() });
    if (speechTimer.current) clearTimeout(speechTimer.current);
    speechTimer.current = setTimeout(() => setSpeech(null), ms);
  }, []);
  const face = useCallback((next: 1 | -1) => {
    facingRef.current = next;
    setFacing(next);
  }, []);

  const wander = useRef<(previous: PigeonAnimation | null) => void>(() => undefined);
  wander.current = (previous) => {
    if (timer.current) clearTimeout(timer.current);
    if (!awake || reduced) return;
    const { mood, free: room } = latest.current;
    const moment = nextMoment(mood, previous);
    if (moment.walkTo === null) {
      setAnimation(moment.animation);
      timer.current = setTimeout(() => wander.current(moment.animation), moment.ms);
      return;
    }
    const target = (moment.walkTo - 0.5) * room;
    const distance = Math.abs(target - xNow.current);
    if (distance < 36) {
      setAnimation('idle');
      timer.current = setTimeout(() => wander.current('walk'), 2200);
      return;
    }
    face(target > xNow.current ? 1 : -1);
    setAnimation('walk');
    const from = xNow.current;
    const ms = (distance / 62) * 1000 / latest.current.profile.animationSpeed;
    const start = Date.now();
    Animated.timing(x, { toValue: target, duration: ms, easing: Easing.linear, useNativeDriver: NATIVE_DRIVER, isInteraction: false }).start(({ finished }) => {
      xNow.current = finished ? target : from + (target - from) * Math.min(1, (Date.now() - start) / ms);
      if (finished) wander.current('walk');
    });
  };

  /** Drops what it was doing and plays something for a while. */
  const perform = useCallback((next: PigeonAnimation, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    x.stopAnimation();
    busyUntil.current = Date.now() + ms;
    setAnimation(next);
    timer.current = setTimeout(() => wander.current(next), ms);
    if (reduced) timer.current = setTimeout(() => setAnimation('idle'), ms);
  }, [x, reduced]);

  useEffect(() => {
    if (!awake) return undefined;
    timer.current = setTimeout(() => wander.current(null), 1800);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      x.stopAnimation();
    };
  }, [awake, reduced, x]);
  // A resized window must not leave the pigeon outside.
  useEffect(() => {
    if (Math.abs(xNow.current) > free / 2) {
      xNow.current = 0;
      x.setValue(0);
    }
  }, [free, x]);
  useEffect(() => () => {
    if (speechTimer.current) clearTimeout(speechTimer.current);
  }, []);

  // A coo now and then.
  useEffect(() => {
    if (!awake || quiet) return undefined;
    const every = setInterval(() => {
      if (Date.now() > busyUntil.current && Math.random() < 0.6) say(pickSpeechPhrase(pigeon.personality ?? 'chaotic', band));
    }, 17_000 * profile.cooGapFactor);
    return () => clearInterval(every);
  }, [awake, quiet, say, pigeon.personality, band, profile]);

  const hop = useCallback((power = 1) => {
    if (reduced) return;
    jump.stopAnimation();
    Animated.sequence([
      Animated.timing(jump, { toValue: -16 * power, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(jump, { toValue: 0, friction: 4, tension: 160, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [jump, reduced]);

  const headX = useCallback(() => left + xNow.current + size * (facingRef.current === 1 ? 0.7 : 0.3), [left, size]);

  // --- Petting ----------------------------------------------------------------------------------
  const meter = useRef(new PetMeter()).current;
  const pokes = useRef(0);
  const purr = useCallback(() => {
    perform(facingRef.current === 1 && Math.random() < 0.5 ? 'coo' : 'happy', 2600);
    say(pickLine(PET_LINES), 2400);
    haptic('success');
  }, [perform, say, t]);
  const hearts = useCallback((count: number) => {
    fx.current?.burst({ x: headX(), y: birdTop + size * 0.2, kind: 'heart', count });
  }, [headX, birdTop, size]);
  const handlers = useRef({ onPet, purr, hearts, hop, say, t, perform });
  handlers.current = { onPet, purr, hearts, hop, say, t, perform };

  const petting = useMemo(() => {
    let last = { x: 0, y: 0 };
    let moved = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        last = { x: 0, y: 0 };
        moved = 0;
      },
      onPanResponderMove: (_, g) => {
        const h = handlers.current;
        const step = Math.hypot(g.dx - last.x, g.dy - last.y);
        if (step < 3) return;
        lean.setValue(Math.max(-1, Math.min(1, (g.dx - last.x) / 14)));
        last = { x: g.dx, y: g.dy };
        moved += step;
        const { heart, cuddle } = meter.stroke(step);
        if (heart) {
          h.hearts(1);
          haptic('select');
        }
        if (cuddle) {
          h.purr();
          h.onPet();
        }
      },
      onPanResponderRelease: () => {
        const h = handlers.current;
        meter.end();
        Animated.spring(lean, { toValue: 0, friction: 4, useNativeDriver: NATIVE_DRIVER }).start();
        if (moved >= 8) return;
        haptic('tap');
        h.hop();
        h.hearts(1);
        if (meter.tap(Date.now()).cuddle) {
          h.purr();
          h.onPet();
        } else {
          pokes.current += 1;
          if (pokes.current % 5 === 1) h.say(pickLine(POKE_LINES), 1900);
        }
      },
      onPanResponderTerminate: () => {
        meter.end();
        lean.setValue(0);
      },
    });
  }, [lean, meter]);

  // --- Feeding ------------------------------------------------------------------------------------
  const plate = { x: width - PLATE - 14, y: height - PLATE - 36 };
  const food = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const foodScale = useRef(new Animated.Value(1)).current;
  const eatingUntil = useRef(0);

  const swallow = useCallback((caption?: string) => {
    if (facingRef.current === -1 && xNow.current > free * 0.2) face(1);
    eatingUntil.current = Date.now() + EAT_MS;
    perform('eat', EAT_MS);
    hop(0.8);
    fx.current?.burst({ x: headX() + size * 0.16 * facingRef.current, y: height * FEET - 30, kind: 'crumb', count: 7, spread: 30 });
    say(caption ?? (pigeon.hunger < 10 ? pickLine(FULL_LINES) : pickFedPhrase(pigeon.personality ?? 'chaotic')));
    haptic('success');
  }, [face, free, perform, hop, headX, size, height, say, pigeon.hunger, pigeon.personality]);

  /** The bite flies from where it is to the ground in front of the beak. */
  const serve = useCallback((from: { x: number; y: number }) => {
    const target = { x: headX() + size * 0.2 * facingRef.current - plate.x - PLATE / 2, y: height * FEET - 26 - plate.y - PLATE / 2 };
    onFeed();
    const land = () => {
      food.setValue({ x: 0, y: 0 });
      foodScale.setValue(0);
      Animated.spring(foodScale, { toValue: 1, friction: 5, useNativeDriver: NATIVE_DRIVER }).start();
      swallow();
    };
    if (reduced) {
      land();
      return;
    }
    if (Date.now() > eatingUntil.current) perform('idle', 700);
    hop(0.6);
    food.setValue(from);
    const ms = 430;
    Animated.parallel([
      Animated.timing(food.x, { toValue: target.x, duration: ms, easing: Easing.linear, useNativeDriver: NATIVE_DRIVER }),
      Animated.sequence([
        Animated.timing(food.y, { toValue: Math.min(from.y, target.y) - 90, duration: ms * 0.45, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(food.y, { toValue: target.y, duration: ms * 0.55, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
      ]),
    ]).start(land);
  }, [headX, size, plate.x, plate.y, height, onFeed, food, foodScale, reduced, perform, hop, swallow]);
  const serveRef = useRef(serve);
  serveRef.current = serve;
  const lastKey = useRef(0);
  const serveByKey = () => {
    // The bite in the air lands first.
    if (Date.now() - lastKey.current < 620) return;
    lastKey.current = Date.now();
    serve({ x: 0, y: 0 });
  };

  const feeding = useMemo(() => {
    let flying = false;
    const shut = () => {
      flying = true;
      setTimeout(() => { flying = false; }, 620);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !flying,
      onMoveShouldSetPanResponder: () => !flying,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        haptic('tap');
        Animated.spring(foodScale, { toValue: 1.18, friction: 5, useNativeDriver: NATIVE_DRIVER }).start();
      },
      onPanResponderMove: (_, g) => food.setValue({ x: g.dx, y: g.dy }),
      onPanResponderRelease: (_, g) => {
        const tapped = Math.hypot(g.dx, g.dy) < 10;
        // Dropped back near the plate: a change of mind.
        if (!tapped && Math.hypot(g.dx, g.dy) < 60) {
          Animated.spring(food, { toValue: { x: 0, y: 0 }, friction: 6, useNativeDriver: NATIVE_DRIVER }).start();
          Animated.spring(foodScale, { toValue: 1, friction: 5, useNativeDriver: NATIVE_DRIVER }).start();
          return;
        }
        shut();
        serveRef.current(tapped ? { x: 0, y: 0 } : { x: g.dx, y: g.dy });
      },
      onPanResponderTerminate: () => food.setValue({ x: 0, y: 0 }),
    });
  }, [food, foodScale]);

  useImperativeHandle(ref, () => ({
    react: (kind, caption) => {
      if (kind === 'feed') swallow(caption);
      else {
        perform('happy', 2800);
        hearts(5);
        if (caption) say(caption);
      }
    },
    celebrate: () => {
      perform('dance', 5200);
      fx.current?.burst({ x: width / 2, y: height * 0.45, kind: 'confetti', count: 34, spread: width / 7 });
    },
    fly: () => {
      perform(profile.flyAnimation, 2600);
      if (profile.flyAnimation === 'fly' && !reduced) {
        Animated.sequence([
          Animated.timing(jump, { toValue: -height * 0.24, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
          Animated.delay(500),
          Animated.timing(jump, { toValue: 0, duration: 1000, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
        ]).start();
      }
    },
    say: (text) => say(text),
    floatText: (text) => fx.current?.burst({ x: headX(), y: birdTop, text }),
  }), [swallow, perform, hearts, say, width, height, profile, jump, reduced, headX, birdTop]);

  // --- Parallax: the far things follow the pigeon and the scroll a little less than the near ones -----
  // While the page scrolls, far things follow it less. The front layer is the ground under the pigeon: it never slides.
  const shift = (depth: number, lag = 0) => {
    const sideways = { translateX: x.interpolate({ inputRange: [-240, 240], outputRange: [240 * depth, -240 * depth] }) };
    if (!scrollY || !lag) return [sideways];
    return [sideways, { translateY: scrollY.interpolate({ inputRange: [0, 400], outputRange: [0, 400 * lag], extrapolate: 'clamp' }) }];
  };
  const wide = width + 60;

  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: shift(0, 0.3) }]}>
        <Sky part={part} width={width} height={height} space={scenery === 'space'} moving={awake} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.layer, { transform: shift(0.05, 0.14) }]}>
        <Backdrop scenery={scenery} layer="far" width={wide} height={height} night={night} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.layer, { transform: shift(0.11) }]}>
        <Backdrop scenery={scenery} layer="near" width={wide} height={height} night={night} />
      </Animated.View>

      {TINT[part] && scenery !== 'space' ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: TINT[part] }]} /> : null}

      <Animated.View style={{ position: 'absolute', left, top: birdTop, width: size, height: size, transform: [{ translateX: x }] }}>
        <Animated.View
          pointerEvents="none"
          style={{ transform: [{ translateY: jump }, { rotate: lean.interpolate({ inputRange: [-1, 1], outputRange: ['-5deg', '5deg'] }) }] }}
        >
          <View style={{ transform: [{ scaleX: facing }] }}>
            <Pip
              animation={animation} size={size} style={style} stage={pigeon.stage} priority={20} paused={!active}
              speed={profile.animationSpeed * (animation === 'eat' ? 1.7 : 1)}
            />
          </View>
        </Animated.View>
        {quiet ? null : (
          <View
            {...petting.panHandlers}
            {...onKeys(() => { purr(); onPet(); })}
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('nest.sceneLabel', { name })}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={() => { purr(); onPet(); }}
            testID="nest-pigeon"
            style={[{ position: 'absolute', left: size * 0.1, right: size * 0.1, top: size * 0.14, bottom: 0 }, noSelect]}
          />
        )}
        {speech ? (
          <View pointerEvents="none" style={[styles.bubbleBox, { bottom: size * 0.84, left: size / 2 - 140 }]}>
            <SpeechBubble key={speech.key} text={speech.text} />
          </View>
        ) : null}
      </Animated.View>

      {quiet ? null : (
        <View style={{ position: 'absolute', left: plate.x, top: plate.y, width: PLATE, height: PLATE }}>
          <View pointerEvents="none" style={[styles.plate, { backgroundColor: colors.surface, borderColor: scheme === 'dark' ? colors.borderStrong : '#FFFFFF' }]} />
          <Animated.View
            {...feeding.panHandlers}
            {...onKeys(serveByKey)}
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('nest.feedLabel', { name, food: tx(`pip.food.${style.food}`) })}
            accessibilityHint={t('nest.feedHint', { name })}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={() => serve({ x: 0, y: 0 })}
            testID="nest-food"
            style={[styles.food, noSelect, { transform: [{ translateX: food.x }, { translateY: food.y }, { scale: foodScale }] }]}
          >
            <PartArt part={`food_${style.food}`} size={FOOD} />
          </Animated.View>
        </View>
      )}
      <Fx ref={fx} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: topInset }} />
    </View>
  );
}

function SpeechBubble({ text }: { text: string }) {
  const { colors, shadow } = useTheme();
  const { locale } = useI18n();
  const { sound, gesture } = pigeonVoice(text, locale);
  const grow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(grow, { toValue: 1, friction: 6, tension: 120, useNativeDriver: NATIVE_DRIVER }).start();
  }, [grow]);
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[styles.bubble, shadow.sm, { backgroundColor: colors.surface, opacity: grow, transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }]}
    >
      <Text style={[styles.bubbleText, { color: colors.textStrong }]} maxFontSizeMultiplier={1.4}>{sound}</Text>
      {gesture ? <Text style={[styles.gesture, { color: colors.muted }]} maxFontSizeMultiplier={1.4}>{gesture}</Text> : null}
      <View style={[styles.tail, { backgroundColor: colors.surface }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: -30, top: 0, right: 0, bottom: 0 },
  bubbleBox: { position: 'absolute', width: 280, alignItems: 'center' },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, maxWidth: 260 },
  gesture: { fontFamily: fonts.regular, fontStyle: 'italic', fontSize: 12.5, lineHeight: 17, textAlign: 'center' },
  bubbleText: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  tail: { position: 'absolute', bottom: -5, left: '56%', width: 12, height: 12, borderRadius: 3, transform: [{ rotate: '45deg' }] },
  plate: { ...StyleSheet.absoluteFill, borderRadius: PLATE / 2, borderWidth: 5, opacity: 0.94, shadowColor: ART.ink, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  food: { width: PLATE, height: PLATE, alignItems: 'center', justifyContent: 'center' },
});
