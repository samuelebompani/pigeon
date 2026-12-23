import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, fonts, radius, shadow } from '../theme';

type Variant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md' | 'lg';

const VARIANT_STYLES: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: colors.white, border: colors.primary },
  secondary: { bg: colors.surface, fg: colors.textStrong, border: colors.borderStrong },
  soft: { bg: colors.primarySoft, fg: colors.primaryDeep, border: colors.primarySoft },
  ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
  danger: { bg: colors.redSoft, fg: colors.red, border: 'transparent' },
  success: { bg: colors.green, fg: colors.white, border: colors.green },
};

const SIZE_STYLES: Record<Size, { paddingVertical: number; paddingHorizontal: number; fontSize: number; minHeight: number }> = {
  sm: { paddingVertical: 7, paddingHorizontal: 13, fontSize: 13, minHeight: 36 },
  md: { paddingVertical: 10, paddingHorizontal: 17, fontSize: 15, minHeight: 44 },
  lg: { paddingVertical: 14, paddingHorizontal: 22, fontSize: 16, minHeight: 52 },
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  loading,
  style,
  fullWidth,
  left,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  fullWidth?: boolean;
  left?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  const v = VARIANT_STYLES[variant];
  const s = SIZE_STYLES[size];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: v.bg,
          borderColor: v.border,
          paddingVertical: s.paddingVertical,
          paddingHorizontal: s.paddingHorizontal,
          minHeight: s.minHeight,
          opacity: inactive ? 0.45 : pressed ? 0.85 : 1,
          transform: [{ scale: pressed && !inactive ? 0.985 : 1 }],
          ...(variant === 'primary' || variant === 'success' ? shadow.sm : null),
        },
        fullWidth ? styles.full : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={v.fg} />
      ) : (
        <View style={styles.content}>
          {left ? <View style={styles.left}>{left}</View> : null}
          <Text style={[styles.label, { color: v.fg, fontSize: s.fontSize }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  full: { alignSelf: 'stretch' },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  left: { marginRight: 8 },
  label: { fontFamily: fonts.semibold, letterSpacing: 0.15 },
});
