import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatDay, formatTime } from '../format';
import { useI18n } from '../i18n';
import type { SecretMessage } from '../secret/session';
import { makeStyles, useTheme } from '../theme';
import { Press, Txt } from '../ui';
import { WaxSeal } from './Parts';
import { safeIso } from './view';

/** One letter: a sheet of paper, not a bubble. The text is only here on screen: no menu, no forwarding, no links. */
export const Letter = memo(function Letter({ letter, name, day, onRetry }: {
  letter: SecretMessage; name: string; day: boolean; onRetry: (id: number) => void;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { mine, state } = letter;
  const sent = safeIso(letter.sentAt);
  const arrived = safeIso(letter.arrivedAt);
  // Their clock may be on another day than the arrival: then the date is shown too.
  const time = !sent ? '' : arrived && sent.slice(0, 10) !== arrived.slice(0, 10) ? `${formatDay(sent, locale)}, ${formatTime(sent)}` : formatTime(sent);
  const failed = mine && state === 'failed';
  const stateText = mine ? t(`secret.state.${state === 'received' ? 'sent' : state}`) : '';
  const paper = (
    <View style={[styles.paper, mine ? styles.mine : null, failed ? styles.failed : null]}>
      <Txt variant="caption" color="woodStrong">{mine ? t('secret.you') : name}</Txt>
      <Txt color="textStrong" selectable style={styles.text}>{letter.text}</Txt>
      <View style={styles.foot}>
        <Txt variant="caption" color="muted">{time}</Txt>
        {mine && state === 'sending' ? <Ionicons name="time-outline" size={14} color={colors.muted} /> : null}
        {failed ? <Ionicons name="alert-circle" size={16} color={colors.red} /> : null}
        {state === 'sent' || state === 'received' ? <WaxSeal size={18} /> : null}
      </View>
    </View>
  );
  return (
    <View>
      {day && arrived ? <Txt variant="caption" color="violetDeep" center style={{ marginVertical: 12 }}>{formatDay(arrived, locale)}</Txt> : null}
      <View style={[styles.row, mine ? { justifyContent: 'flex-end' } : null]} accessibilityLabel={stateText || undefined} testID={`letter-${mine ? 'mine' : 'theirs'}-${state}`}>
        {failed ? <Press onPress={() => onRetry(letter.id)} accessibilityLabel={stateText} style={styles.limit}>{paper}<Txt variant="caption" color="red" style={{ textAlign: 'right', marginTop: 3 }}>{stateText}</Txt></Press>
          : <View style={styles.limit}>{paper}</View>}
      </View>
    </View>
  );
});

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 5 },
  limit: { maxWidth: '86%', minWidth: 120 },
  paper: { backgroundColor: colors.woodPale, borderRadius: 5, borderWidth: 1, borderColor: colors.woodSoft, borderLeftWidth: 5, borderLeftColor: '#D9647A', paddingHorizontal: 14, paddingTop: 8, paddingBottom: 7, gap: 3 },
  mine: { backgroundColor: colors.surface, borderColor: colors.border, borderLeftWidth: 1, borderLeftColor: colors.border, borderRightWidth: 5, borderRightColor: '#7A6FC4' },
  failed: { borderColor: colors.red, borderWidth: StyleSheet.hairlineWidth * 2 },
  text: { fontSize: 16, lineHeight: 23 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, minHeight: 18 },
}));
