import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { fonts } from '../theme';
import { NATIVE_DRIVER } from '../ui/hooks';
import { Feather } from './art';
import { useSignal, type Signal } from './signal';

/** Over a picture: the same in both themes. */
export const HUD = { bg: 'rgba(255, 255, 255, 0.92)', ink: '#2C3550', pink: '#FFC9D6', pinkInk: '#5A1F33' };

export function ScoreHud({ score }: { score: Signal<number> }) {
  const value = useSignal(score);
  const { t } = useI18n();
  return (
    <View style={styles.score} accessible accessibilityLabel={t('games.score', { score: value })} testID="game-score">
      <Animated.Text style={styles.scoreText} allowFontScaling={false}>{value}</Animated.Text>
    </View>
  );
}

/** Seconds left; the last ten beat like a heart. */
export function TimeHud({ seconds }: { seconds: Signal<number> }) {
  const value = useSignal(seconds);
  const { t } = useI18n();
  const beat = useRef(new Animated.Value(1)).current;
  const last = value <= 10 && value > 0;
  useEffect(() => {
    if (!last) return;
    beat.setValue(1.25);
    Animated.spring(beat, { toValue: 1, friction: 4, useNativeDriver: NATIVE_DRIVER }).start();
  }, [last, value, beat]);
  return (
    <Animated.View style={[styles.pill, last ? { backgroundColor: HUD.pink } : null, { transform: [{ scale: beat }] }]} accessible accessibilityLabel={t('games.seconds', { seconds: value })}>
      <Animated.Text style={[styles.pillText, last ? { color: HUD.pinkInk } : null]} allowFontScaling={false}>{value}</Animated.Text>
    </Animated.View>
  );
}

export function FeatherHud({ feathers, total }: { feathers: Signal<number>; total: number }) {
  const left = useSignal(feathers);
  const { t } = useI18n();
  return (
    <View style={[styles.pill, { flexDirection: 'row', gap: 2 }]} accessible accessibilityLabel={t('games.feathers', { count: left })}>
      {Array.from({ length: total }, (_, i) => <Feather key={i} on={i < left} size={23} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  score: { minWidth: 76, height: 48, paddingHorizontal: 18, borderRadius: 24, backgroundColor: HUD.bg, alignItems: 'center', justifyContent: 'center' },
  scoreText: { fontFamily: fonts.displayBold, fontSize: 27, color: HUD.ink, fontVariant: ['tabular-nums'] },
  pill: { minWidth: 52, height: 44, paddingHorizontal: 11, borderRadius: 22, backgroundColor: HUD.bg, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: fonts.displayBold, fontSize: 20, color: HUD.ink, fontVariant: ['tabular-nums'] },
});
