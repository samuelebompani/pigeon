import React from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { haptic, type HapticKind } from '../haptics';
import { useTheme } from '../theme';

export type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Vibration on press; phones only. */
  feedback?: HapticKind | null;
  /** How it reacts: a small squeeze, a background, or just dimming. */
  effect?: 'scale' | 'highlight' | 'dim';
};

const SELECTABLE = new Set(['tab', 'option', 'row', 'gridcell']);

/** react-native-web drops accessibilityState, so screen readers in a browser would never hear what is selected. */
function webState(role: PressableProps['accessibilityRole'], state: PressableProps['accessibilityState']): object | null {
  if (Platform.OS !== 'web' || !state) return null;
  const { selected, checked, busy, expanded } = state;
  return {
    // aria-selected means something only on these roles; a selected button is a pressed one.
    ...(selected === undefined ? null : SELECTABLE.has(role ?? '') ? { 'aria-selected': selected } : role === 'button' ? { 'aria-pressed': selected } : null),
    ...(checked === undefined ? null : { 'aria-checked': checked }),
    ...(busy === undefined ? null : { 'aria-busy': busy }),
    ...(expanded === undefined ? null : { 'aria-expanded': expanded }),
  };
}

/** Every tappable thing goes through here, so press, hover and focus behave the same everywhere. */
export function Press({
  children, style, feedback = null, effect = 'dim', disabled, onPress, accessibilityRole = 'button', ...rest
}: PressProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      disabled={disabled}
      {...webState(accessibilityRole, rest.accessibilityState)}
      {...rest}
      onPress={onPress ? (event) => {
        if (feedback) haptic(feedback);
        onPress(event);
      } : undefined}
      style={(state) => {
        const { pressed } = state;
        const hovered = (state as { hovered?: boolean }).hovered && !disabled;
        return [
          style,
          effect === 'highlight' && (pressed || hovered) ? { backgroundColor: pressed ? colors.surface3 : colors.surface2 } : null,
          effect === 'scale' && pressed ? { transform: [{ scale: 0.97 }], opacity: 0.92 } : null,
          effect === 'dim' && pressed ? { opacity: 0.6 } : null,
          effect !== 'highlight' && hovered && !pressed ? { opacity: 0.92 } : null,
          Platform.OS === 'web' ? ({ cursor: disabled ? 'default' : 'pointer', transitionDuration: '120ms' } as ViewStyle) : null,
        ];
      }}
    >
      {children}
    </Pressable>
  );
}
