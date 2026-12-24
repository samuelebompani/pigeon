import React from 'react';
import { StyleSheet, View } from 'react-native';
import { hungerBand } from '@pigeon/shared';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Txt } from '../ui/Txt';

/** How well fed the pigeon is, the same everywhere: a full bar is a full tummy, so a snack makes it grow. */
export function HungerBar({ hunger, large = false }: { hunger: number; large?: boolean }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const full = Math.round(100 - Math.max(0, Math.min(100, hunger)));
  const band = hungerBand(hunger);
  const fill = { content: colors.neck, hungry: colors.beak, desperate: colors.pinkStrong }[band];
  const text = t(`pigeon.hunger.${band}`);
  return (
    <View
      style={large ? styles.large : styles.row} accessible accessibilityRole="progressbar" accessibilityLabel={`${text}. ${t('pigeon.tummy', { percent: full })}`}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={full} testID="tummy"
    >
      {large ? <Txt variant="label">{text}</Txt> : null}
      <View style={[styles.track, large ? styles.thick : styles.thin, { backgroundColor: colors.surface3 }]}>
        <View style={{ height: '100%', borderRadius: 5, width: `${Math.max(4, full)}%`, backgroundColor: fill }} />
      </View>
      {large ? null : <Txt variant="caption" color="muted">{text}</Txt>}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  large: { gap: 6, alignSelf: 'stretch' },
  track: { borderRadius: 5, overflow: 'hidden' },
  thin: { flex: 1, height: 7 },
  thick: { height: 10 },
});
