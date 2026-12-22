import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { hungerBand } from '@pigeon/shared';
import { colors, fonts } from '../theme';

const BAND_COLORS: Record<string, string> = {
  content: colors.green,
  hungry: '#d08a3a',
  desperate: colors.red,
};

export function HungerBar({ hunger, showLabel = true, label }: { hunger: number; showLabel?: boolean; label?: string }) {
  const band = hungerBand(hunger);
  const pct = Math.max(0, Math.min(100, hunger));
  return (
    <View style={styles.wrap}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%`, backgroundColor: BAND_COLORS[band] }]} />
      </View>
      {showLabel ? (
        <Text style={styles.label}>{label ?? `${Math.round(pct)}%`}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  track: {
    flex: 1,
    height: 8,
    borderRadius: 999,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 999 },
  label: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted, minWidth: 38, textAlign: 'right' },
});
