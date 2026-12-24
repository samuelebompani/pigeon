import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { fonts, useTheme, type ThemeColors } from '../theme';

const VARIANTS = {
  hero: { fontFamily: fonts.displayBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  title: { fontFamily: fonts.displayBold, fontSize: 21, lineHeight: 27, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  label: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 18 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15 },
} satisfies Record<string, TextStyle>;

export type TxtVariant = keyof typeof VARIANTS;

const DEFAULT_COLOR: Record<TxtVariant, keyof ThemeColors> = {
  hero: 'textStrong', title: 'textStrong', heading: 'textStrong', body: 'text', label: 'text', small: 'muted', caption: 'faint',
};

/** Text in the app's type scale. `color` is a theme colour name. */
export function Txt({
  variant = 'body', color, center, style, ...rest
}: TextProps & { variant?: TxtVariant; color?: keyof ThemeColors; center?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      accessibilityRole={variant === 'hero' || variant === 'title' ? 'header' : undefined}
      {...rest}
      style={[VARIANTS[variant], { color: colors[color ?? DEFAULT_COLOR[variant]] }, center ? { textAlign: 'center' } : null, style]}
    />
  );
}
