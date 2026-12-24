import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Keyboard, StyleSheet, View } from 'react-native';
import {
  behaviourProfile,
  type PigeonAnimation,
  type PigeonLifeStage,
  type PigeonStyle,
} from '@pigeon/shared';
import { CarryItem, type CarryKind } from '../art/icons';
import { easingFor, flightCurve, walkCurve, type Curve, type Point, type Pose } from '../art/flight-plan';
import { useAppVisible } from '../lifecycle';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import { Pip } from './Pip';

const BIRD_SIZE = 80;
const PERCH_SCALE = 0.55;
const BASE_DOVECOTE_WIDTH = 58;

export type PerchRect = { x: number; y: number; width: number; height: number };

type Bounds = { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };
type GroundAction = 'peck' | 'walk' | 'idle' | 'coo' | 'happy' | 'hop' | 'read' | 'sleep' | 'dance' | 'sad' | 'skate' | 'eat';

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickOne<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

const CARRY_SIZE = 26;

export type DeliverOptions = {
  /** What it holds on the way. Default: 'postcard'. */
  carry?: CarryKind | null;
  duration?: number;
  /** Default true. False: it flies out of sight, and comes back when `away` turns false (or after a moment). */
  returnHome?: boolean;
};

export type FlyingPipHandle = {
  /**
   * Flies from one place to another, in the coordinates of the overlay (the middle of the bird).
   * `from` null: from where it is now. Resolves at the arrival: false when the flight was interrupted.
   */
  deliver: (from: Point | null, to: Point, options?: DeliverOptions) => Promise<boolean>;
  /** Starts a free flight now, like a new `trigger`. */
  fly: () => void;
  /** Goes straight back to the roof. */
  cancel: () => void;
};

export type FlyingPipProps = {
  active: boolean;
  style?: Partial<PigeonStyle> | null;
  trigger?: number;
  dovecote?: PerchRect | null;
  area?: PerchRect | null;
  personality?: string | null;
  hunger?: number;
  stage?: PigeonLifeStage | null;
  /** Held in the beak for as long as it is set. */
  carry?: CarryKind | null;
  /** Out on an errand or a delivery: the roof is empty. When it turns false, Pip flies back in. */
  away?: boolean;
  ref?: React.Ref<FlyingPipHandle>;
};

/**
 * The chat pigeon: it perches on the dovecote roof next to its name and, from
 * time to time, leaves for a flight around the messages and comes back.
 * Port of the pigeon-php flight logic: free roam, ground stops (peck, walk,
 * coo, idle...), short dashes and animated turns.
 *
 * Every leg is computed once and handed to the native driver, so JavaScript does nothing while Pip is in the air.
 * With the app in the background, or with reduced motion, it just sits on the roof.
 */
export function FlyingPip({
  active,
  style,
  trigger = 0,
  dovecote,
  area,
  personality,
  hunger,
  stage,
  carry = null,
  away = false,
  ref,
}: FlyingPipProps) {
  const xAnim = useRef(new Animated.Value(0)).current;
  const yAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(PERCH_SCALE)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  const [animation, setAnimation] = useState<PigeonAnimation>('idle');
  const [speed, setSpeed] = useState(1);
  const [facing, setFacingState] = useState<1 | -1>(1);
  const [ready, setReady] = useState(false);
  const [delivery, setDelivery] = useState<CarryKind | null>(null);
  const [gone, setGone] = useState(away);
  const visible = useAppVisible();
  const reduced = useReducedMotion();
  const lively = active && visible && !reduced;

  const facingRef = useRef<1 | -1>(1);
  const flyingRef = useRef(false);
  const awayRef = useRef(away);
  const wasAwayRef = useRef(away);
  const comeBackRef = useRef<(() => void) | null>(null);
  const deliverRef = useRef<FlyingPipHandle['deliver'] | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const dovecoteRef = useRef<PerchRect | null>(dovecote ?? null);
  const areaRef = useRef<PerchRect | null>(area ?? null);
  const styleRef = useRef(style);
  const personalityRef = useRef(personality ?? null);
  const stageRef = useRef<PigeonLifeStage>(stage ?? 'adult');
  const hungerRef = useRef(hunger ?? 0);
  const startFlightRef = useRef<(() => void) | null>(null);
  const lastPatternRef = useRef('');
  const autoFlightsRef = useRef(0);
  const turnDoneRef = useRef<(() => void) | null>(null);

  dovecoteRef.current = dovecote ?? null;
  areaRef.current = area ?? null;
  styleRef.current = style;
  personalityRef.current = personality ?? null;
  stageRef.current = stage ?? 'adult';
  hungerRef.current = hunger ?? 0;
  awayRef.current = away;

  const rotate = rotateAnim.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });

  const handlePipDone = () => {
    const done = turnDoneRef.current;
    turnDoneRef.current = null;
    done?.();
  };

  const homePose = (): Pose | null => {
    const d = dovecoteRef.current;
    if (!d) return null;
    const scale = Math.max(0.42, Math.min(1, (d.width / BASE_DOVECOTE_WIDTH) * PERCH_SCALE));
    return {
      x: d.x + d.width * 0.62 - BIRD_SIZE / 2,
      y: d.y + d.height * 0.12 - BIRD_SIZE / 2,
      scale,
      rotate: 0,
    };
  };

  // Keep the perched pose in sync with the dovecote layout (pinned banner, etc.).
  useEffect(() => {
    if (!active) {
      setReady(false);
      return;
    }
    const home = homePose();
    if (!home) return;
    if (!flyingRef.current) {
      xAnim.setValue(home.x);
      yAnim.setValue(home.y);
      scaleAnim.setValue(home.scale);
      rotateAnim.setValue(0);
      setAnimation('idle');
      setSpeed(1);
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, dovecote?.x, dovecote?.y, dovecote?.width, dovecote?.height]);

  useEffect(() => {
    if (trigger > 0) startFlightRef.current?.();
  }, [trigger]);

  useImperativeHandle(ref, () => ({
    deliver: (from, to, options) => deliverRef.current?.(from, to, options) ?? Promise.resolve(false),
    fly: () => startFlightRef.current?.(),
    cancel: () => cancelRef.current?.(),
  }), []);

  useEffect(() => {
    if (away === wasAwayRef.current) return;
    wasAwayRef.current = away;
    if (!away && comeBackRef.current) comeBackRef.current();
    else setGone(away);
  }, [away]);

  useEffect(() => {
    if (!lively) {
      flyingRef.current = false;
      startFlightRef.current = null;
      turnDoneRef.current?.();
      return;
    }

    let disposed = false;
    let current: Promise<void> = Promise.resolve();
    let autoTimer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<() => void>();

    let here: Pose = homePose() ?? { x: 0, y: 0, scale: PERCH_SCALE, rotate: 0 };

    const place = (pose: Pose) => {
      here = pose;
      xAnim.setValue(pose.x);
      yAnim.setValue(pose.y);
      scaleAnim.setValue(pose.scale);
      rotateAnim.setValue(pose.rotate);
    };

    const setFacing = (next: 1 | -1) => {
      if (facingRef.current === next) return;
      facingRef.current = next;
      setFacingState(next);
    };

    const wait = (ms: number): Promise<boolean> => new Promise((resolve) => {
      if (disposed) {
        resolve(false);
        return;
      }
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pending.delete(cancel);
        resolve(ok && !disposed);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(() => finish(true), ms);
      pending.add(cancel);
    });

    /** Follows a curve without any work per frame in JavaScript. Ends at curve(1). */
    const animate = (duration: number, curve: Curve): Promise<boolean> => new Promise((resolve) => {
      if (disposed) {
        resolve(false);
        return;
      }
      const from = here;
      const to = curve(1);
      const start = Date.now();
      let settled = false;
      const flight = Animated.parallel(([[xAnim, 'x'], [yAnim, 'y'], [scaleAnim, 'scale'], [rotateAnim, 'rotate']] as const).map(([value, key]) => (
        Animated.timing(value, { ...easingFor(from, curve, key), duration, useNativeDriver: NATIVE_DRIVER, isInteraction: false })
      )));
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        pending.delete(cancel);
        // The native side has the real position; this is where the bird was on its curve.
        here = ok ? to : curve(Math.min(1, (Date.now() - start) / duration));
        resolve(ok && !disposed);
      };
      const cancel = () => {
        finish(false);
        flight.stop();
      };
      pending.add(cancel);
      flight.start(({ finished }) => finish(finished));
    });

    const turnBird = (nextFacing: 1 | -1, pos: Point | null, scale: number): Promise<boolean> => {
      if (disposed) return Promise.resolve(false);
      if (nextFacing === facingRef.current) return Promise.resolve(true);
      if (pos) place({ x: pos.x, y: pos.y, scale, rotate: 0 });
      setAnimation('turn');
      setSpeed(randomBetween(2.1, 2.7));
      return new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          pending.delete(cancel);
          turnDoneRef.current = null;
          resolve(ok && !disposed);
        };
        const cancel = () => finish(false);
        const timer = setTimeout(() => finish(true), 2400);
        pending.add(cancel);
        turnDoneRef.current = () => finish(true);
      }).then((ok) => {
        if (ok) setFacing(nextFacing);
        return ok;
      });
    };

    const getFlightBounds = (): Bounds | null => {
      const a = areaRef.current;
      if (!a) return null;
      const minX = a.x + 4;
      const maxX = Math.max(minX, a.x + a.width - BIRD_SIZE - 4);
      const topEdge = a.y + 4;
      const bottomEdge = a.y + a.height - BIRD_SIZE - 4;
      const maxY = Math.max(topEdge, bottomEdge);
      let minY = Math.max(0, Math.min(topEdge, maxY));
      if (maxY - minY < 80) minY = Math.max(0, maxY - 80);
      return { minX, maxX, minY, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
    };

    const randomPoint = (
      bounds: Bounds,
      options: { from?: Point; minDist?: number; ground?: boolean } = {},
    ): Point => {
      const low = options.ground ? bounds.minY + bounds.height * 0.5 : bounds.minY;
      const high = Math.max(low, bounds.maxY);
      const from = options.from;
      const minDist = options.minDist ?? 0;
      let fallback: Point | null = null;
      let fallbackDist = -1;
      for (let attempt = 0; attempt < 14; attempt += 1) {
        const point = { x: randomBetween(bounds.minX, bounds.maxX), y: randomBetween(low, high) };
        if (!from) return point;
        const dist = Math.hypot(point.x - from.x, point.y - from.y);
        if (dist >= minDist) return point;
        if (dist > fallbackDist) {
          fallback = point;
          fallbackDist = dist;
        }
      }
      return fallback ?? { x: bounds.maxX, y: high };
    };

    const animateLeg = (
      from: Point,
      to: Point,
      bounds: Bounds,
      options: { scaleFrom: number; scaleTo: number; bend?: number; lift?: number; duration: number },
    ): Promise<boolean> => {
      place({ ...from, scale: options.scaleFrom, rotate: 0 });
      return animate(options.duration, flightCurve(from, to, bounds, { ...options, facing: facingRef.current }));
    };

    const launchTo = async (from: Point, target: Point, bounds: Bounds, options: { duration?: number } = {}): Promise<boolean> => {
      const dx = target.x - from.x;
      const facing = Math.abs(dx) > 10 ? (dx < 0 ? -1 : 1) : facingRef.current;
      const dist = Math.hypot(dx, target.y - from.y);
      const perchScale = homePose()?.scale ?? PERCH_SCALE;
      if (!(await turnBird(facing, from, perchScale))) return false;
      if (disposed) return false;
      place({ x: from.x, y: from.y, scale: perchScale, rotate: 0 });
      setAnimation('fly');
      setSpeed(randomBetween(1, 1.2));
      const duration = options.duration ?? Math.max(900, Math.min(3200, (dist / randomBetween(170, 240)) * 1000));
      return animateLeg(from, target, bounds, {
        scaleFrom: perchScale,
        scaleTo: 1,
        bend: randomBetween(-0.25, 0.25),
        lift: -randomBetween(0.06, 0.24) * Math.min(240, dist),
        duration,
      });
    };

    const flyTo = async (
      from: Point,
      target: Point,
      bounds: Bounds,
      options: { bend?: number; lift?: number; duration?: number; pace?: number; scaleFrom?: number; scaleTo?: number } = {},
    ): Promise<boolean> => {
      const dx = target.x - from.x;
      let facing = facingRef.current;
      if (Math.abs(dx) > 16) facing = dx < 0 ? -1 : 1;
      const scaleFrom = options.scaleFrom ?? 1;
      const scaleTo = options.scaleTo ?? 1;
      if (!(await turnBird(facing, from, scaleFrom))) return false;
      if (disposed) return false;
      setAnimation('fly');
      setSpeed(randomBetween(1, 1.25));
      const dist = Math.hypot(dx, target.y - from.y);
      const pace = options.pace ?? randomBetween(170, 260);
      const duration = options.duration ?? Math.max(750, Math.min(4600, (dist / pace) * 1000));
      return animateLeg(from, target, bounds, {
        scaleFrom,
        scaleTo,
        bend: options.bend,
        lift: options.lift,
        duration,
      });
    };

    const walkBird = async (
      from: Point,
      bounds: Bounds,
      options: { minDistance?: number; maxDistance?: number; direction?: 1 | -1 } = {},
    ): Promise<Point | null> => {
      const distance = randomBetween(options.minDistance ?? 45, options.maxDistance ?? 150);
      const preferred = options.direction ?? (Math.random() < 0.5 ? -1 : 1);
      let facing = preferred;
      let targetX = from.x + distance * facing;
      if (targetX < bounds.minX + 4 || targetX > bounds.maxX - 4) {
        facing = (facing === 1 ? -1 : 1) as 1 | -1;
        targetX = from.x + distance * facing;
      }
      targetX = Math.max(bounds.minX, Math.min(bounds.maxX, targetX));
      if (Math.abs(targetX - from.x) < 18) {
        const opposite = from.x - targetX >= 0 ? bounds.maxX : bounds.minX;
        targetX = opposite;
        facing = targetX < from.x ? -1 : 1;
      }
      if (Math.abs(targetX - from.x) < 18) {
        setAnimation('idle');
        setSpeed(1);
        return (await wait(900)) ? from : null;
      }
      if (!(await turnBird(facing, from, 1))) return null;
      if (disposed) return null;
      setAnimation('walk');
      setSpeed(randomBetween(1.05, 1.35));
      const walkDistance = Math.abs(targetX - from.x);
      const duration = Math.max(700, (walkDistance / randomBetween(60, 88)) * 1000);
      const target = { x: targetX, y: from.y };
      place({ ...from, scale: 1, rotate: 0 });
      return (await animate(duration, walkCurve(from, targetX, facingRef.current))) ? target : null;
    };

    const groundWeights = (): Record<GroundAction, number> => {
      const hunger = Math.max(0, Math.min(100, Number(hungerRef.current) || 0));
      const personality = personalityRef.current;
      const accessories = styleRef.current?.accessories ?? [];
      const weights: Record<GroundAction, number> = {
        peck: 27, walk: 25, idle: 17, coo: 19,
        happy: 6, hop: 6, read: 5, sleep: 4,
        dance: 3, eat: 3, sad: 2, skate: 1,
      };
      if (hunger >= 80) {
        weights.peck += 24;
        weights.sad += 8;
        weights.eat += 3;
        weights.idle -= 6;
      } else if (hunger >= 40) {
        weights.peck += 10;
        weights.eat += 2;
      }
      if (accessories.includes('skates')) weights.skate += 18;
      if (personality === 'grumpy') {
        weights.peck += 12;
        weights.coo -= 6;
        weights.happy -= 3;
        weights.sad += 3;
      } else if (personality === 'affectionate') {
        weights.coo += 14;
        weights.peck -= 4;
        weights.happy += 8;
        weights.hop += 4;
      } else if (personality === 'chaotic') {
        weights.walk += 14;
        weights.idle -= 6;
        weights.dance += 9;
        weights.hop += 5;
        weights.sleep -= 3;
      } else if (personality === 'lazy') {
        weights.idle += 16;
        weights.walk -= 6;
        weights.sleep += 10;
        weights.read += 4;
        weights.hop -= 2;
      } else if (personality === 'dramatic') {
        weights.coo += 12;
        weights.peck -= 2;
        weights.sad += 5;
        weights.happy += 4;
      }
      // Age shifts the balance: chicks bounce around, elders doze and read.
      const stage = stageRef.current;
      if (stage === 'baby') {
        weights.hop += 10;
        weights.happy += 6;
        weights.dance += 3;
        weights.sleep -= 2;
      } else if (stage === 'young') {
        weights.hop += 5;
        weights.walk += 5;
        weights.dance += 2;
      } else if (stage === 'elder') {
        weights.sleep += 12;
        weights.idle += 8;
        weights.read += 6;
        weights.hop -= 2;
        weights.dance -= 2;
      }
      return weights;
    };

    const pickGroundAction = (weights: Record<GroundAction, number>, previous: string): GroundAction => {
      const entries = (Object.entries(weights) as [GroundAction, number][]).filter(([name, weight]) => weight > 0 && name !== previous);
      const pool = entries.length > 0 ? entries : (Object.entries(weights) as [GroundAction, number][]).filter(([, weight]) => weight > 0);
      const total = pool.reduce((sum, [, weight]) => sum + weight, 0);
      let roll = Math.random() * total;
      for (const [name, weight] of pool) {
        roll -= weight;
        if (roll <= 0) return name;
      }
      return pool[0]?.[0] ?? 'idle';
    };

    const performGroundAction = async (
      action: GroundAction,
      from: Point,
      bounds: Bounds,
      options: { direction?: 1 | -1; minDistance?: number; maxDistance?: number } = {},
    ): Promise<Point | null> => {
      if (action === 'walk') return walkBird(from, bounds, options);
      setAnimation(action);
      place({ ...from, scale: 1, rotate: 0 });
      let duration: [number, number];
      let speedValue = 1;
      if (action === 'peck') {
        speedValue = randomBetween(1.08, 1.35);
        duration = [1600, 2900];
      } else if (action === 'coo') {
        duration = [2300, 3200];
      } else if (action === 'idle') {
        duration = [1500, 3100];
      } else {
        const timings: Record<Exclude<GroundAction, 'walk' | 'peck' | 'coo' | 'idle'>, [number, number, number]> = {
          happy: [2000, 3000, 1],
          hop: [1700, 2600, 1.1],
          read: [2700, 3900, 1],
          sleep: [2800, 4200, 1],
          dance: [2200, 3400, 1],
          sad: [2300, 3300, 1],
          skate: [1900, 3000, 1],
          eat: [2500, 3600, 1],
        };
        const timing = timings[action];
        duration = [timing[0], timing[1]];
        speedValue = timing[2];
      }
      setSpeed(speedValue);
      return (await wait(randomBetween(duration[0], duration[1]))) ? from : null;
    };

    const runGroundSequence = async (
      startPos: Point,
      bounds: Bounds,
      options: { count?: number } = {},
    ): Promise<Point | null> => {
      let pos = { ...startPos };
      const weights = groundWeights();
      const count = options.count ?? (Math.random() < 0.4 ? 1 : Math.random() < 0.8 ? 2 : 3);
      let previous = '';
      for (let i = 0; i < count; i += 1) {
        const action = pickGroundAction(weights, previous);
        previous = action;
        const next = await performGroundAction(action, pos, bounds);
        if (!next) return null;
        pos = next;
      }
      return pos;
    };

    const choosePattern = (): 'roam' | 'perch' | 'stroll' | 'dash' => {
      const options: { name: 'roam' | 'perch' | 'stroll' | 'dash'; weight: number }[] = [
        { name: 'roam', weight: 26 },
        { name: 'perch', weight: 32 },
        { name: 'stroll', weight: 24 },
        { name: 'dash', weight: 18 },
      ];
      const available = options.filter((option) => option.name !== lastPatternRef.current);
      const pool = available.length > 0 ? available : options;
      const total = pool.reduce((sum, option) => sum + option.weight, 0);
      let roll = Math.random() * total;
      let chosen = pool[pool.length - 1].name;
      for (const option of pool) {
        roll -= option.weight;
        if (roll <= 0) {
          chosen = option.name;
          break;
        }
      }
      lastPatternRef.current = chosen;
      return chosen;
    };

    const runRoam = async (bounds: Bounds, home: Pose): Promise<boolean> => {
      const legs = 3 + Math.floor(randomBetween(0, 3));
      let pos: Point = { x: home.x, y: home.y };
      let target = randomPoint(bounds, { from: pos, minDist: 120 });
      if (!(await launchTo(pos, target, bounds))) return false;
      pos = target;
      for (let i = 1; i < legs; i += 1) {
        target = randomPoint(bounds, { from: pos, minDist: 105 });
        if (!(await flyTo(pos, target, bounds, {
          bend: randomBetween(-0.38, 0.38),
          lift: -randomBetween(0.05, 0.3) * Math.min(240, bounds.height * 0.5),
        }))) return false;
        pos = target;
      }
      return flyTo(pos, home, bounds, { scaleTo: home.scale, pace: randomBetween(200, 280) });
    };

    const runPerch = async (bounds: Bounds, home: Pose): Promise<boolean> => {
      const stops = Math.random() < 0.55 ? 1 : 2;
      let target = randomPoint(bounds, { from: home, minDist: 110, ground: true });
      if (!(await launchTo(home, target, bounds))) return false;
      let pos: Point = target;
      for (let stop = 0; stop < stops; stop += 1) {
        if (stop > 0) {
          const next = randomPoint(bounds, { from: pos, minDist: 90, ground: true });
          if (!(await flyTo(pos, next, bounds, { duration: randomBetween(1000, 2300) }))) return false;
          pos = next;
        }
        const nextPos = await runGroundSequence(pos, bounds, { count: stop < stops - 1 ? 1 : undefined });
        if (!nextPos) return false;
        pos = nextPos;
      }
      return flyTo(pos, home, bounds, { scaleTo: home.scale, pace: randomBetween(200, 280) });
    };

    const runStroll = async (bounds: Bounds, home: Pose): Promise<boolean> => {
      const target = randomPoint(bounds, { from: home, minDist: 100, ground: true });
      if (!(await launchTo(home, target, bounds))) return false;
      let pos: Point = target;
      const opening = Math.random() < 0.55 ? 'peck' : pickGroundAction(groundWeights(), 'walk');
      const startAction: GroundAction = opening === 'walk' ? 'peck' : opening;
      let nextPos = await performGroundAction(startAction, pos, bounds);
      if (!nextPos) return false;
      pos = nextPos;
      const firstDirection = (facingRef.current === 1 ? -1 : 1) as 1 | -1;
      if (!(await turnBird(firstDirection, pos, 1))) return false;
      if (disposed) return false;
      nextPos = await walkBird(pos, bounds, { direction: firstDirection, minDistance: 55, maxDistance: 140 });
      if (!nextPos) return false;
      pos = nextPos;
      const afterWalk = pickOne<GroundAction>(['peck', 'coo', 'idle', 'peck']);
      nextPos = await performGroundAction(afterWalk, pos, bounds);
      if (!nextPos) return false;
      pos = nextPos;
      if (Math.random() < 0.6) {
        const secondDirection = (facingRef.current === 1 ? -1 : 1) as 1 | -1;
        if (!(await turnBird(secondDirection, pos, 1))) return false;
        if (disposed) return false;
        nextPos = await walkBird(pos, bounds, { direction: secondDirection, minDistance: 40, maxDistance: 120 });
        if (!nextPos) return false;
        pos = nextPos;
        nextPos = await performGroundAction('peck', pos, bounds);
        if (!nextPos) return false;
        pos = nextPos;
      }
      return flyTo(pos, home, bounds, { scaleTo: home.scale, pace: randomBetween(200, 280) });
    };

    const runDash = async (bounds: Bounds, home: Pose): Promise<boolean> => {
      const target = randomPoint(bounds, { from: home, minDist: 80, ground: Math.random() < 0.6 });
      if (!(await launchTo(home, target, bounds, { duration: randomBetween(800, 1800) }))) return false;
      let pos: Point = target;
      if (Math.random() < 0.6) {
        const action = pickOne<GroundAction>(['peck', 'peck', 'idle', 'coo']);
        const nextPos = await performGroundAction(action, pos, bounds);
        if (!nextPos) return false;
        pos = nextPos;
      }
      return flyTo(pos, home, bounds, { scaleTo: home.scale, pace: randomBetween(220, 320) });
    };

    const runEpisode = async (bounds: Bounds, home: Pose): Promise<void> => {
      const pattern = choosePattern();
      if (pattern === 'perch') await runPerch(bounds, home);
      else if (pattern === 'stroll') await runStroll(bounds, home);
      else if (pattern === 'dash') await runDash(bounds, home);
      else await runRoam(bounds, home);
    };

    const nextFlightDelay = () => {
      let base: number;
      if (autoFlightsRef.current === 0) base = randomBetween(2800, 6000);
      else {
        const mood = Math.random();
        if (mood < 0.58) base = randomBetween(3500, 8500);
        else if (mood < 0.87) base = randomBetween(8500, 16000);
        else base = randomBetween(16000, 28000);
      }
      // Chicks are restless, elders take long naps between flights.
      const stage = stageRef.current;
      const factor = stage === 'baby' ? 0.8 : stage === 'elder' ? 1.45 : 1;
      return base * factor;
    };

    const scheduleNext = () => {
      if (disposed) return;
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (disposed) return;
        if (Keyboard.isVisible()) {
          scheduleNext();
          return;
        }
        start();
      }, nextFlightDelay());
    };

    /** Interrupts what Pip is doing. Resolves when it is ready for something else. */
    const interrupt = (): Promise<void> => {
      [...pending].forEach((cancel) => cancel());
      return current;
    };

    /** Runs one story and then settles on the roof, unless another story took over. */
    const perform = (story: () => Promise<unknown>) => {
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = null;
      flyingRef.current = true;
      const mine = story().then(() => undefined, () => undefined);
      current = mine;
      void mine.then(() => {
        if (disposed || current !== mine) return;
        flyingRef.current = false;
        setDelivery(null);
        const perch = homePose();
        if (perch) place(perch);
        setAnimation('idle');
        setSpeed(1);
        scheduleNext();
      });
    };

    const start = () => {
      if (disposed || flyingRef.current) return;
      const bounds = getFlightBounds();
      const home = homePose();
      if (!bounds || !home || awayRef.current) {
        scheduleNext();
        return;
      }
      autoFlightsRef.current += 1;
      setGone(false);
      place(home);
      setAnimation('idle');
      setSpeed(1);
      perform(() => runEpisode(bounds, home));
    };

    /** In from the right edge, back to the roof. */
    const flyIn = async (): Promise<boolean> => {
      const bounds = getFlightBounds();
      const home = homePose();
      setGone(false);
      if (!bounds || !home) return false;
      const edge = { x: bounds.maxX + BIRD_SIZE, y: bounds.minY + bounds.height * 0.3 };
      setFacing(-1);
      setAnimation('fly');
      place({ ...edge, scale: 1, rotate: 0 });
      return flyTo(edge, home, bounds, { scaleTo: home.scale, pace: 230 });
    };

    comeBackRef.current = () => {
      void interrupt().then(() => {
        if (!disposed && !awayRef.current) perform(flyIn);
      });
    };
    cancelRef.current = () => {
      void interrupt();
    };
    deliverRef.current = async (from, to, options = {}) => {
      await interrupt();
      const bounds = getFlightBounds();
      if (disposed || !bounds) return false;
      const corner = (point: Point): Point => ({ x: point.x - BIRD_SIZE / 2, y: point.y - BIRD_SIZE / 2 });
      return new Promise<boolean>((resolve) => {
        perform(async () => {
          let arrived = false;
          try {
            setGone(false);
            setDelivery(options.carry === undefined ? 'postcard' : options.carry);
            const startAt = from ? corner(from) : { x: here.x, y: here.y };
            const target = corner(to);
            arrived = await flyTo(startAt, target, bounds, { scaleFrom: from ? 1 : here.scale, duration: options.duration });
            setDelivery(null);
            resolve(arrived);
            if (!arrived) return;
            const home = homePose();
            if (options.returnHome !== false) {
              if (home) await flyTo(target, home, bounds, { scaleTo: home.scale, pace: 230 });
              return;
            }
            setGone(true);
            // The caller has a moment to say that Pip is away; otherwise it was only a short trip.
            if ((await wait(2500)) && !awayRef.current) await flyIn();
          } finally {
            resolve(arrived);
          }
        });
      });
    };

    startFlightRef.current = start;
    scheduleNext();

    return () => {
      disposed = true;
      if (autoTimer) clearTimeout(autoTimer);
      pending.forEach((cancel) => cancel());
      pending.clear();
      turnDoneRef.current?.();
      flyingRef.current = false;
      startFlightRef.current = null;
      comeBackRef.current = null;
      deliverRef.current = null;
      cancelRef.current = null;
      [xAnim, yAnim, scaleAnim, rotateAnim].forEach((value) => value.stopAnimation());
      const perch = homePose();
      if (perch) place(perch);
      setGone(awayRef.current);
      setDelivery(null);
      setAnimation('idle');
      setSpeed(1);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lively]);

  const held = delivery ?? carry;

  return (
    <View pointerEvents="none" style={styles.overlay}>
      {active && ready && !gone ? (
        <Animated.View
          style={[
            styles.bird,
            {
              transform: [
                { translateX: xAnim },
                { translateY: yAnim },
                { rotate },
                { scale: scaleAnim },
              ],
            },
          ]}
        >
          <View style={{ transform: [{ scaleX: facing === -1 ? -1 : 1 }] }}>
            <Pip
              animation={animation}
              speed={speed * behaviourProfile(personalityRef.current, stageRef.current).animationSpeed}
              loop={animation !== 'turn'}
              onDone={handlePipDone}
              size={BIRD_SIZE}
              style={style}
              stage={stage}
              priority={10}
            />
            {held && animation !== 'turn' ? <View style={styles.carry}><CarryItem kind={held} size={CARRY_SIZE} /></View> : null}
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Just under the beak.
  carry: { position: 'absolute', left: BIRD_SIZE * 0.86 - CARRY_SIZE / 2, top: BIRD_SIZE * 0.38 - CARRY_SIZE / 4 },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 8,
  },
  bird: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: BIRD_SIZE,
    height: BIRD_SIZE,
  },
});
