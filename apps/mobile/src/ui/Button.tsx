import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fonts, HIT, radius, useTheme, type Theme } from '../theme';
import { Press } from './Press';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'pink' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md' | 'lg';

function look({ colors }: Theme, variant: ButtonVariant): { bg: string; fg: string; border: string } {
  switch (variant) {
    case 'primary': return { bg: colors.primary, fg: colors.onPrimary, border: colors.primary };
    case 'secondary': return { bg: colors.surface, fg: colors.textStrong, border: colors.borderStrong };
    case 'soft': return { bg: colors.primarySoft, fg: colors.primaryDeep, border: colors.primarySoft };
    case 'pink': return { bg: colors.pink, fg: colors.onPink, border: colors.pink };
    case 'ghost': return { bg: 'transparent', fg: colors.primary, border: 'transparent' };
    case 'danger': return { bg: colors.redSoft, fg: colors.red, border: colors.redSoft };
    case 'success': return { bg: colors.green, fg: colors.onPrimary, border: colors.green };
  }
}

const SIZES: Record<Size, { paddingVertical: number; paddingHorizontal: number; fontSize: number; minHeight: number }> = {
  sm: { paddingVertical: 7, paddingHorizontal: 14, fontSize: 13, minHeight: 36 },
  md: { paddingVertical: 10, paddingHorizontal: 18, fontSize: 15, minHeight: HIT },
  lg: { paddingVertical: 14, paddingHorizontal: 22, fontSize: 16, minHeight: 52 },
};

export type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: IconName;
  left?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

export function Button({
  title, onPress, variant = 'primary', size = 'md', disabled, loading, fullWidth, icon, left, style,
  accessibilityLabel, accessibilityHint,
}: ButtonProps) {
  const theme = useTheme();
  const v = look(theme, variant);
  const { fontSize, ...box } = SIZES[size];
  const inactive = Boolean(disabled || loading);
  return (
    <Press
      onPress={onPress}
      disabled={inactive}
      effect="scale"
      feedback="tap"
      hitSlop={size === 'sm' ? 6 : 0}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      style={[
        styles.base, box, { backgroundColor: v.bg, borderColor: v.border },
        variant === 'primary' || variant === 'pink' ? theme.shadow.sm : null,
        disabled && !loading ? { opacity: 0.45 } : null,
        fullWidth ? { alignSelf: 'stretch' } : null,
        style,
      ]}
    >
      {/* The label keeps its place while loading, so the button does not change width. */}
      <View style={[styles.content, loading ? { opacity: 0 } : null]}>
        {left ?? (icon ? <Ionicons name={icon} size={fontSize + 3} color={v.fg} /> : null)}
        <Text style={[styles.label, { color: v.fg, fontSize }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{title}</Text>
      </View>
      {loading ? <ActivityIndicator size="small" color={v.fg} style={StyleSheet.absoluteFill} /> : null}
    </Press>
  );
}

/** Round icon button, 44 px to the touch. `label` is required: it is all a screen reader has. */
export function IconButton({
  icon, label, onPress, onLongPress, tone = 'plain', size = HIT, iconSize = 22, disabled, badge, style,
}: {
  icon: IconName; label: string; onPress?: () => void; onLongPress?: () => void;
  tone?: 'plain' | 'soft' | 'primary' | 'pink' | 'danger'; size?: number; iconSize?: number;
  disabled?: boolean; badge?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const [bg, fg] = {
    plain: ['transparent', colors.textStrong], soft: [colors.surface3, colors.textStrong],
    primary: [colors.primary, colors.onPrimary], pink: [colors.pink, colors.onPink], danger: [colors.redSoft, colors.red],
  }[tone];
  return (
    <Press
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      feedback="tap"
      effect={tone === 'plain' ? 'highlight' : 'scale'}
      hitSlop={Math.max(0, (HIT - size) / 2)}
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={[styles.icon, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, opacity: disabled ? 0.4 : 1 }, style]}
    >
      <Ionicons name={icon} size={iconSize} color={fg} />
      {badge ? <View style={[styles.dot, { backgroundColor: colors.pinkStrong, borderColor: colors.surface }]} /> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  content: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { flexShrink: 1, fontFamily: fonts.semibold, letterSpacing: 0.15 },
  icon: { alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 8, right: 8, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
});
