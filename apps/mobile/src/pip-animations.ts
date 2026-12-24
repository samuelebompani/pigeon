import { pipPartNames, pipStyle, pipWithParts, type PipStyleOptions } from '@pigeon/shared';
import { Lru } from './art/lru';
import { PIP_PARTS } from './art/pip-parts';
import type { PipAnimation } from './components/pip-types';

// Native only: the web fetches the same files from /lottie.
// Each file is read the first time it is played. Requiring them all here would build every animation
// in memory when the app starts.
export const PIP_ANIMATIONS: Record<PipAnimation, () => unknown> = {
  idle: () => require('../assets/lottie/pip-idle.json'),
  walk: () => require('../assets/lottie/pip-walk.json'),
  peck: () => require('../assets/lottie/pip-peck.json'),
  coo: () => require('../assets/lottie/pip-coo.json'),
  fly: () => require('../assets/lottie/pip-fly.json'),
  turn: () => require('../assets/lottie/pip-turn.json'),
  hop: () => require('../assets/lottie/pip-hop.json'),
  sleep: () => require('../assets/lottie/pip-sleep.json'),
  happy: () => require('../assets/lottie/pip-happy.json'),
  dance: () => require('../assets/lottie/pip-dance.json'),
  read: () => require('../assets/lottie/pip-read.json'),
  sad: () => require('../assets/lottie/pip-sad.json'),
  skate: () => require('../assets/lottie/pip-skate.json'),
  eat: () => require('../assets/lottie/pip-eat.json'),
  'flies-around': () => require('../assets/lottie/pip-flies-around.json'),
};

const styled = new Lru<object>(6);

/** The dressed animation. The same look always gives the same object, so the player is not reloaded. */
export function dressedPip(lookKey: string, animation: PipAnimation, options: PipStyleOptions): object {
  return styled.getOrCreate(lookKey, () => {
    const available = PIP_PARTS[animation] ?? {};
    const parts = pipPartNames(options).filter((name) => available[name]).map((name) => available[name]());
    return pipStyle(pipWithParts(PIP_ANIMATIONS[animation](), parts), options) as object;
  });
}
