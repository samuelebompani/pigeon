import { useEffect, useRef } from 'react';
import { FixedSteps, STEP_S } from './loop';

/** Calls `step` in equal slices of time and `draw` once per frame, while `running`. Neither may set state on every call. */
export function useGameLoop(running: boolean, step: (dt: number) => void, draw: () => void): void {
  const latest = useRef({ step, draw });
  latest.current = { step, draw };
  useEffect(() => {
    if (!running) return undefined;
    const clock = new FixedSteps();
    let frame = requestAnimationFrame(function tick(now: number) {
      const steps = clock.take(now);
      for (let i = 0; i < steps; i += 1) latest.current.step(STEP_S);
      latest.current.draw();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
}
