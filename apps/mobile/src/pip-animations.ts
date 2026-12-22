import type { PigeonAnimation } from '@pigeon/shared';

// Static registry so Metro bundles every Lottie file for native and web.
// (If bundle size becomes a concern, lazy-load via fetch on web instead.)
// 'flies-around' is kept so old chat messages using the retired sticker still render.
export const PIP_ANIMATIONS: Record<PigeonAnimation | 'flies-around', unknown> = {
  idle: require('../assets/lottie/pip-idle.json'),
  walk: require('../assets/lottie/pip-walk.json'),
  peck: require('../assets/lottie/pip-peck.json'),
  coo: require('../assets/lottie/pip-coo.json'),
  fly: require('../assets/lottie/pip-fly.json'),
  turn: require('../assets/lottie/pip-turn.json'),
  hop: require('../assets/lottie/pip-hop.json'),
  sleep: require('../assets/lottie/pip-sleep.json'),
  happy: require('../assets/lottie/pip-happy.json'),
  dance: require('../assets/lottie/pip-dance.json'),
  read: require('../assets/lottie/pip-read.json'),
  sad: require('../assets/lottie/pip-sad.json'),
  skate: require('../assets/lottie/pip-skate.json'),
  eat: require('../assets/lottie/pip-eat.json'),
  'flies-around': require('../assets/lottie/pip-flies-around.json'),
};
