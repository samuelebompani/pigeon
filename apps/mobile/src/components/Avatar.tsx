import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AVATAR_COLOR_HEX } from '@pigeon/shared';
import { colors, fonts } from '../theme';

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
      <Text style={{ fontSize: size * 0.5, lineHeight: size * 0.62, fontFamily: fonts.regular }}>{emoji}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
});
