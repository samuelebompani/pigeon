import type { PigeonAnimation, PigeonStyle } from '@pigeon/shared';

export type PipProps = {
  animation?: PigeonAnimation;
  style?: Partial<PigeonStyle> | null;
  size?: number;
  loop?: boolean;
  speed?: number;
  onDone?: () => void;
};
