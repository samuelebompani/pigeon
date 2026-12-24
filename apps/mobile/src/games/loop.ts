/** Turns uneven frames into equal steps, so a game plays the same on a slow phone and on a 120 Hz screen. */
export const STEP_S = 1 / 120;
/** After a long pause the game goes on from where it was, without jumping ahead. */
const MAX_FRAME_S = 0.1;

export class FixedSteps {
  private rest = 0;
  private last: number | null = null;

  /** How many steps to run for a frame at `now` (milliseconds). */
  take(now: number): number {
    const seconds = this.last === null ? 0 : Math.min(MAX_FRAME_S, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.rest += seconds;
    const steps = Math.floor(this.rest / STEP_S + 1e-9);
    this.rest = Math.max(0, this.rest - steps * STEP_S);
    return steps;
  }

  /** Call when the game stops, so the pause does not count. */
  reset(): void {
    this.last = null;
  }
}
