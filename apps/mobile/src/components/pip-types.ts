import type { PigeonAnimation, PigeonLifeStage, PigeonStyle } from '@pigeon/shared';

/** 'flies-around' is a retired sticker that old messages still use. */
export type PipAnimation = PigeonAnimation | 'flies-around';

export type PipProps = {
  animation?: PipAnimation;
  style?: Partial<PigeonStyle> | null;
  /** Chicks are smaller with a tuft, youngsters have a cowlick, elders have bushy brows. */
  stage?: PigeonLifeStage | null;
  size?: number;
  loop?: boolean;
  speed?: number;
  /** With loop={false}: called once at the end, also when only the still picture is shown. */
  onDone?: () => void;
  /** Always the still picture. Use it for lists, pickers and sticker history. */
  still?: boolean;
  /** Only two pigeons move at a time in the whole app. Higher wins; with a tie, the latest one wins. */
  priority?: number;
  /** Keeps the current frame, for example while the screen is not focused. */
  paused?: boolean;
};

const STAGE_SCALE: Record<string, number> = { baby: 0.78, young: 0.9 };

/** Size of a life stage. Younger pigeons keep their feet on the same line. */
export function stageTransform(stage: string | null | undefined, size: number) {
  const scale = STAGE_SCALE[stage ?? ''] ?? 1;
  return scale === 1 ? undefined : [{ translateY: (size * (1 - scale)) * 0.42 }, { scale }];
}
