import React from 'react';
import { View } from 'react-native';
import type { LeaderboardEntry } from '@pigeon/shared';
import { displayName } from '../data';
import { useI18n } from '../i18n';
import { makeStyles } from '../theme';
import { Txt, UserAvatar } from '../ui';
import { rank } from './scoring';

const MEDALS = ['#FFD45E', '#CBD5E3', '#E3A977'];

/** Best score of each person this week. */
export function Board({ entries, myId, title }: { entries: readonly LeaderboardEntry[]; myId: number | undefined; title?: string }) {
  const { t } = useI18n();
  const styles = useStyles();
  const ranked = rank(entries, myId);
  return (
    <View style={styles.board}>
      {title ? <Txt variant="label" color="muted">{title}</Txt> : null}
      {ranked.length === 0 ? <Txt variant="small">{t('games.boardEmpty')}</Txt> : null}
      {ranked.map(({ user, score, place, me }) => (
        <View key={user.id} accessible accessibilityLabel={`${displayName(user)}, ${t('games.place', { place })}, ${t('games.points', { count: score })}`}
          style={[styles.row, me ? styles.mine : null]}>
          <View style={[styles.medal, { backgroundColor: MEDALS[place - 1] ?? 'transparent' }]}>
            <Txt variant="label" maxFontSizeMultiplier={1.1} style={place <= 3 ? { color: '#3B3347' } : null}>{place}</Txt>
          </View>
          <UserAvatar user={user} size={34} />
          <Txt variant="heading" numberOfLines={1} style={{ flex: 1 }}>{displayName(user)}</Txt>
          <Txt variant="title" color={me ? 'primaryDeep' : 'textStrong'} style={{ fontVariant: ['tabular-nums'] }}>{score}</Txt>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  board: { gap: 4, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 8, borderRadius: radius.md },
  mine: { backgroundColor: colors.primarySoft },
  medal: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
}));
