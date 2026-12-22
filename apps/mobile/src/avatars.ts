import type { ImageSourcePropType } from 'react-native';
import { normalizeAvatarId, type AvatarId } from '@pigeon/shared';

// Bundled illustrated avatars (256x256 PNGs generated from the SVG sources in the repo history).
export const AVATAR_SOURCES: Record<AvatarId, ImageSourcePropType> = {
  pigeon: require('../assets/avatars/pigeon.png'),
  wing: require('../assets/avatars/wing.png'),
  egg: require('../assets/avatars/egg.png'),
  nest: require('../assets/avatars/nest.png'),
  leaf: require('../assets/avatars/leaf.png'),
  cloud: require('../assets/avatars/cloud.png'),
  moon: require('../assets/avatars/moon.png'),
  star: require('../assets/avatars/star.png'),
};

export function avatarSource(value: unknown): ImageSourcePropType {
  return AVATAR_SOURCES[normalizeAvatarId(value)];
}
