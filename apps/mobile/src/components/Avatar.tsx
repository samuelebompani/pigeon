import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { AVATAR_COLOR_HEX } from '@pigeon/shared';
import { avatarSource } from '../avatars';
import { colors } from '../theme';

/**
 * Illustrated profile picture: a coloured badge with one of Pigeon's custom
 * icons (pigeon, wing, egg, nest, leaf, cloud, moon, star). `emoji` accepts
 * current avatar ids as well as legacy emoji values.
 */
export function Avatar({
  emoji,
  color,
  size = 44,
  ring,
}: {
  emoji: string;
  color: string;
  size?: number;
  ring?: boolean;
}) {
  const base = AVATAR_COLOR_HEX[color] ?? colors.primary;
  const iconSize = Math.round(size * 0.7);
  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: `${base}26`,
          borderColor: ring ? base : `${base}55`,
          borderWidth: ring ? 2 : 1,
        },
      ]}
    >
      <Image
        source={avatarSource(emoji)}
        style={{ width: iconSize, height: iconSize }}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
