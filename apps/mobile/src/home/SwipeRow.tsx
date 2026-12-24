import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { haptic, Txt, useTheme, type IconName } from '../ui';

export type SwipeAction = { icon: IconName; label: string; tone: 'primary' | 'pink'; onSwipe: () => void };
const TRIGGER = 84;

/** Drag a row sideways to act on it. The same actions are in its menu, so nothing depends on knowing the gesture. */
export function SwipeRow({ left, right, enabled, children }: {
  /** Shown on the left, reached by dragging to the right. */
  left: SwipeAction; right: SwipeAction; enabled: boolean; children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const actions = useRef({ left, right });
  actions.current = { left, right };
  const armed = useRef(false);
  const pan = useMemo(() => {
    const settle = () => Animated.spring(x, { toValue: 0, bounciness: 0, useNativeDriver: false }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        x.setValue(Math.max(-130, Math.min(130, g.dx)));
        const past = Math.abs(g.dx) > TRIGGER;
        if (past && !armed.current) haptic('select');
        armed.current = past;
      },
      onPanResponderRelease: (_, g) => {
        armed.current = false;
        settle();
        if (g.dx > TRIGGER) actions.current.left.onSwipe();
        else if (g.dx < -TRIGGER) actions.current.right.onSwipe();
      },
      onPanResponderTerminate: settle,
    });
  }, [x]);
  if (!enabled) return <>{children}</>;
  const side = (action: SwipeAction, align: 'flex-start' | 'flex-end') => {
    const fg = action.tone === 'pink' ? 'onPink' : 'onPrimary';
    const shown = align === 'flex-start'
      ? x.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' })
      : x.interpolate({ inputRange: [-1, 0], outputRange: [1, 0], extrapolate: 'clamp' });
    return (
      <Animated.View
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
        style={[StyleSheet.absoluteFill, styles.side, { alignItems: align, backgroundColor: colors[action.tone], opacity: shown }]}
      >
        <View style={styles.label}>
          <Ionicons name={action.icon} size={22} color={colors[fg]} />
          <Txt variant="caption" color={fg}>{action.label}</Txt>
        </View>
      </Animated.View>
    );
  };
  return (
    <View style={[{ overflow: 'hidden' }, Platform.OS === 'web' ? ({ touchAction: 'pan-y', userSelect: 'none', WebkitTouchCallout: 'none' } as unknown as ViewStyle) : null]}>
      {side(left, 'flex-start')}
      {side(right, 'flex-end')}
      <Animated.View {...pan.panHandlers} style={{ backgroundColor: colors.surface, transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  side: { justifyContent: 'center', paddingHorizontal: 18 },
  label: { alignItems: 'center', gap: 2, minWidth: 64 },
});
