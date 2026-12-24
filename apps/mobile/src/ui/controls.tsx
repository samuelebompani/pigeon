// Smaller pieces: Badge, Switch, Segmented, ListRow, Section, Skeleton, EmptyState, ProgressRing.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import { fonts, HIT, makeStyles, useTheme, type ThemeColors } from '../theme';
import { Button, type ButtonProps, type IconName } from './Button';
import { NATIVE_DRIVER, useReducedMotion } from './hooks';
import { Press } from './Press';
import { Txt } from './Txt';

// --- Badge ---------------------------------------------------------------------------
export type BadgeTone = 'primary' | 'pink' | 'neutral' | 'green' | 'violet' | 'beak' | 'red';

function badgeColors(colors: ThemeColors, tone: BadgeTone): [string, string] {
  switch (tone) {
    case 'primary': return [colors.primary, colors.onPrimary];
    case 'pink': return [colors.pink, colors.onPink];
    case 'neutral': return [colors.surface3, colors.muted];
    case 'green': return [colors.greenSoft, colors.greenStrong];
    case 'violet': return [colors.violetSoft, colors.violetDeep];
    case 'beak': return [colors.beakSoft, colors.beakDeep];
    case 'red': return [colors.redSoft, colors.red];
  }
}

/** Unread counter (`count`, nothing at zero) or a short label. */
export function Badge({ count, label, tone = 'primary', icon, accessibilityLabel }: {
  count?: number; label?: string; tone?: BadgeTone; icon?: IconName; accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  if (count !== undefined && count <= 0) return null;
  const [bg, fg] = badgeColors(colors, tone);
  const text = count !== undefined ? (count > 99 ? '99+' : String(count)) : label;
  return (
    <View style={[badge.wrap, { backgroundColor: bg }]} accessible accessibilityLabel={accessibilityLabel ?? text}>
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : null}
      {text ? <Text style={[badge.text, { color: fg }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{text}</Text> : null}
    </View>
  );
}
const badge = StyleSheet.create({
  wrap: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 7, gap: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fonts.bold, fontSize: 11.5 },
});

// --- Switch -----------------------------------------------------------------------------
export function Switch({ value, onValueChange, label, disabled }: {
  value: boolean; onValueChange: (value: boolean) => void; label: string; disabled?: boolean;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const position = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(position, { toValue: value ? 1 : 0, duration: reduced ? 0 : 150, useNativeDriver: NATIVE_DRIVER }).start();
  }, [value, reduced, position]);
  return (
    <Press
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      aria-checked={value}
      disabled={disabled}
      feedback="select"
      hitSlop={8}
      onPress={() => onValueChange(!value)}
      style={{ width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: value ? colors.primary : colors.borderStrong, opacity: disabled ? 0.45 : 1 }}
    >
      <Animated.View
        style={{
          width: 24, height: 24, borderRadius: 12, backgroundColor: value ? colors.onPrimary : colors.surface,
          transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }],
        }}
      />
    </Press>
  );
}

// --- Segmented ---------------------------------------------------------------------------
export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: ReadonlyArray<{ value: T; label: string; icon?: IconName }>; value: T; onChange: (value: T) => void; label: string;
}) {
  const { colors, scheme, shadow } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[segmented.wrap, { backgroundColor: colors.surface3 }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Press
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: active }}
            aria-checked={active}
            feedback="select"
            onPress={() => onChange(option.value)}
            style={[segmented.item, active ? [{ backgroundColor: scheme === 'dark' ? colors.primarySoft : colors.surface }, shadow.sm] : null]}
          >
            {option.icon ? <Ionicons name={option.icon} size={16} color={active ? colors.primaryDeep : colors.muted} /> : null}
            <Txt variant="label" color={active ? 'primaryDeep' : 'muted'} numberOfLines={1}>{option.label}</Txt>
          </Press>
        );
      })}
    </View>
  );
}
const segmented = StyleSheet.create({
  wrap: { flexDirection: 'row', borderRadius: 16, padding: 4, gap: 2 },
  item: { flex: 1, minHeight: HIT - 6, borderRadius: 13, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
});

// --- Rows ----------------------------------------------------------------------------------
export type ListRowProps = {
  title: string;
  subtitle?: React.ReactNode;
  left?: React.ReactNode;
  icon?: IconName;
  right?: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Right click on the web. Gets the pointer position for a Menu anchor. */
  onContextMenu?: (anchor: { x: number; y: number }) => void;
  danger?: boolean;
  selected?: boolean;
  disabled?: boolean;
  /** Shows an arrow, for rows that open another screen. */
  chevron?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export const ListRow = React.memo(function ListRow({
  title, subtitle, left, icon, right, onPress, onLongPress, onContextMenu, danger, selected, disabled, chevron,
  accessibilityLabel, style,
}: ListRowProps) {
  const { colors } = useTheme();
  const styles = useRowStyles();
  const content = (
    <>
      {left ?? (icon ? (
        <View style={[styles.icon, danger ? { backgroundColor: colors.redSoft } : null]}>
          <Ionicons name={icon} size={19} color={danger ? colors.red : colors.primaryDeep} />
        </View>
      ) : null)}
      <View style={styles.text}>
        <Txt variant="heading" style={styles.title} color={danger ? 'red' : 'textStrong'} numberOfLines={1}>{title}</Txt>
        {typeof subtitle === 'string' ? <Txt variant="small" numberOfLines={2}>{subtitle}</Txt> : subtitle}
      </View>
      {right}
      {chevron ? <Ionicons name="chevron-forward" size={18} color={colors.faint} /> : null}
    </>
  );
  const box = [styles.row, selected ? { backgroundColor: colors.primarySoft } : null, disabled ? { opacity: 0.5 } : null, style];
  if (!onPress && !onLongPress) return <View style={box}>{content}</View>;
  const web = onContextMenu
    ? {
      onContextMenu: (event: { preventDefault(): void; nativeEvent: { pageX: number; pageY: number } }) => {
        event.preventDefault();
        onContextMenu({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
      },
    }
    : null;
  return (
    <Press
      {...(web as object)}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      disabled={disabled}
      effect={selected ? 'dim' : 'highlight'}
      // Without a label browsers read the icon's font character as part of the name.
      accessibilityLabel={accessibilityLabel ?? (typeof subtitle === 'string' && subtitle.trim() ? `${title}, ${subtitle}` : title)}
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      style={box}
    >
      {content}
    </Press>
  );
});

/** Titled group of rows on a card. */
export function Section({ title, footer, children, style }: {
  title?: string; footer?: string; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const styles = useRowStyles();
  return (
    <View style={[{ gap: 8 }, style]}>
      {title ? <Txt variant="label" color="muted" accessibilityRole="header" style={{ paddingHorizontal: 6 }}>{title}</Txt> : null}
      <View style={styles.card}>{children}</View>
      {footer ? <Txt variant="small" style={{ paddingHorizontal: 6 }}>{footer}</Txt> : null}
    </View>
  );
}

const useRowStyles = makeStyles(({ colors, radius }) => ({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md },
  text: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: 15.5 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 4 },
}));

// --- Skeleton -----------------------------------------------------------------------------------
/** Grey placeholder while something loads. */
export function Skeleton({ width = '100%', height = 14, radius = 8, style }: {
  width?: DimensionValue; height?: number; radius?: number; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    if (reduced) return;
    const step = (toValue: number) =>
      Animated.timing(pulse, { toValue, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER });
    const loop = Animated.loop(Animated.sequence([step(1), step(0.5)]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);
  return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: colors.surface3, opacity: pulse }, style]} />;
}

/** Placeholder for a list of chats or people. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
          <Skeleton width={48} height={48} radius={24} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width={`${45 + ((i * 17) % 30)}%`} />
            <Skeleton width={`${65 + ((i * 23) % 30)}%`} height={11} />
          </View>
        </View>
      ))}
    </View>
  );
}

// --- Empty state ------------------------------------------------------------------------------------
/** Nothing here yet, or something went wrong: a picture (usually a PipPoster), a line and a way forward. */
export function EmptyState({ art, title, body, action, secondary }: {
  art?: React.ReactNode; title: string; body?: string;
  action?: Pick<ButtonProps, 'title' | 'onPress' | 'icon' | 'loading'>; secondary?: Pick<ButtonProps, 'title' | 'onPress' | 'icon'>;
}) {
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 }}>
      {art}
      <Txt variant="title" center>{title}</Txt>
      {body ? <Txt color="muted" center style={{ maxWidth: 340 }}>{body}</Txt> : null}
      {action ? <Button {...action} style={{ marginTop: 8 }} /> : null}
      {secondary ? <Button {...secondary} variant="ghost" /> : null}
    </View>
  );
}

// --- Progress ring --------------------------------------------------------------------------------------
/** Progress from 0 to 1: uploads, pigeon level, recording time. `children` sit in the middle. */
export function ProgressRing({ value, size = 44, stroke = 4, color = 'primary', label, children }: {
  value: number; size?: number; stroke?: number; color?: keyof ThemeColors; label: string; children?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const progress = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surface3} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={colors[color]} strokeWidth={stroke} fill="none"
          strokeLinecap="round" strokeDasharray={`${length}`} strokeDashoffset={length * (1 - progress)}
        />
      </Svg>
      {children}
    </View>
  );
}
