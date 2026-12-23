import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, StyleSheet, View } from 'react-native';
import {
  behaviourProfile,
  type PigeonAnimation,
  type PigeonLifeStage,
  type PigeonStyle,
} from '@pigeon/shared';
import { Pip } from './Pip';

const BIRD_SIZE = 80;
const PERCH_SCALE = 0.55;
const BASE_DOVECOTE_WIDTH = 58;

export type PerchRect = { x: number; y: number; width: number; height: number };

type Bounds = { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };
type Point = { x: number; y: number };
type Pose = Point & { scale: number; rotate: number };
type GroundAction = 'peck' | 'walk' | 'idle' | 'coo' | 'happy' | 'hop' | 'read' | 'sleep' | 'dance' | 'sad' | 'skate' | 'eat';

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickOne<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/**
 * The chat pigeon: it perches on the dovecote roof next to its name and, from
 * time to time, leaves for a flight around the messages and comes back.
 * Port of the pigeon-php flight logic: free roam, ground stops (peck, walk,
 * coo, idle...), short dashes and animated turns.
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
}: {
  active: boolean;
  style?: Partial<PigeonStyle> | null;
  trigger?: number;
  dovecote?: PerchRect | null;
  area?: PerchRect | null;
  personality?: string | null;
  hunger?: number;
  stage?: PigeonLifeStage | null;
}) {
  const xAnim = useRef(new Animated.Value(0)).current;
  const yAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(PERCH_SCALE)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  const [animation, setAnimation] = useState<PigeonAnimation>('idle');
  const [speed, setSpeed] = useState(1);
  const [facing, setFacingState] = useState<1 | -1>(1);
  const [ready, setReady] = useState(false);

  const facingRef = useRef<1 | -1>(1);
  const flyingRef = useRef(false);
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

  useEffect(() => {
    if (!active) {
      flyingRef.current = false;
      startFlightRef.current = null;
      turnDoneRef.current?.();
      return;
    }

    let disposed = false;
    let autoTimer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<() => void>();

    const place = (pose: Pose) => {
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

    const animate = (duration: number, step: (t: number) => void): Promise<boolean> => new Promise((resolve) => {
      if (disposed) {
        resolve(false);
        return;
      }
      const start = Date.now();
      let raf = 0;
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cancelAnimationFrame(raf);
        pending.delete(cancel);
        resolve(ok && !disposed);
      };
      const cancel = () => finish(false);
      pending.add(cancel);
      step(0);
      const tick = () => {
        if (settled) return;
        const raw = (Date.now() - start) / Math.max(1, duration);
        step(Math.min(1, raw));
        if (raw >= 1) finish(true);
        else raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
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
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / dist;
      const ny = dx / dist;
      const bend = options.bend ?? randomBetween(-0.26, 0.26);
      const lift = options.lift ?? -randomBetween(0.04, 0.2) * Math.min(dist, 240);
      const c1 = { x: from.x + dx * 0.34 + nx * bend * dist, y: from.y + dy * 0.34 + ny * bend * dist + lift };
      const c2 = { x: from.x + dx * 0.66 - nx * bend * dist * 0.55, y: from.y + dy * 0.66 - ny * bend * dist * 0.55 + lift * 0.75 };
      const minX = Math.min(bounds.minX, from.x, to.x);
      const maxX = Math.max(bounds.maxX, from.x, to.x);
      const minY = Math.min(bounds.minY, from.y, to.y);
      const maxY = Math.max(bounds.maxY, from.y, to.y);
      const pad = 6;
      const facingNow = facingRef.current;

      return animate(options.duration, (t) => {
        const et = easeInOut(t);
        const rest = 1 - et;
        const x = rest ** 3 * from.x + 3 * rest ** 2 * et * c1.x + 3 * rest * et ** 2 * c2.x + et ** 3 * to.x;
        const y = rest ** 3 * from.y + 3 * rest ** 2 * et * c1.y + 3 * rest * et ** 2 * c2.y + et ** 3 * to.y;
        const tx = 3 * rest ** 2 * (c1.x - from.x) + 6 * rest * et * (c2.x - c1.x) + 3 * et ** 2 * (to.x - c2.x);
        const ty = 3 * rest ** 2 * (c1.y - from.y) + 6 * rest * et * (c2.y - c1.y) + 3 * et ** 2 * (to.y - c2.y);
        const slope = Math.atan2(ty, Math.max(24, Math.abs(tx))) * (180 / Math.PI);
        const rot = t <= 0 || t >= 1 ? 0 : Math.max(-14, Math.min(14, slope * 0.5)) * facingNow;
        place({
          x: Math.max(minX - pad, Math.min(maxX + pad, x)),
          y: Math.max(minY - pad, Math.min(maxY + pad, y)),
          scale: options.scaleFrom + (options.scaleTo - options.scaleFrom) * et,
          rotate: rot,
        });
      }).then((ok) => {
        if (ok) place({ x: to.x, y: to.y, scale: options.scaleTo, rotate: 0 });
        return ok;
      });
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
      const startX = from.x;
      const y = from.y;
      const facingNow = facingRef.current;
      const moved = await animate(duration, (t) => {
        const bob = t <= 0 || t >= 1 ? 0 : Math.abs(Math.sin(t * Math.PI * 2)) * 1.3;
        const tilt = t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI) * 1.4 * facingNow;
        place({ x: startX + (targetX - startX) * t, y: y - bob, scale: 1, rotate: tilt });
      });
      if (!moved) return null;
      const target = { x: targetX, y };
      place({ ...target, scale: 1, rotate: 0 });
      return target;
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

    const start = () => {
      if (disposed || flyingRef.current) return;
      const bounds = getFlightBounds();
      const home = homePose();
      if (!bounds || !home) {
        scheduleNext();
        return;
      }
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
      flyingRef.current = true;
      autoFlightsRef.current += 1;
      place(home);
      setAnimation('idle');
      setSpeed(1);
      void (async () => {
        try {
          await runEpisode(bounds, home);
        } catch {
          // Interrupted flight: fall through and put Pip back on the roof.
        }
        if (disposed) return;
        flyingRef.current = false;
        const perch = homePose();
        if (perch) place(perch);
        setAnimation('idle');
        setSpeed(1);
        scheduleNext();
      })();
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
      setAnimation('idle');
      setSpeed(1);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return (
    <View pointerEvents="none" style={styles.overlay}>
      {active && ready ? (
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
            />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
