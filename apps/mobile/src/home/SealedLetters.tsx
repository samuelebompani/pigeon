import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSecretChats } from '../data';
import { useI18n } from '../i18n';
import { Badge, makeStyles, Press, Txt, useTheme } from '../ui';
import { sealedNews } from './logic';

/** A line above the chats when sealed letters or a request wait. Like the notification, it never says from whom. */
export function SealedLetters({ onOpen }: { onOpen: () => void }) {
  const { chats } = useSecretChats();
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { letters, requests } = sealedNews(chats);
  if (letters + requests === 0) return null;
  const text = letters ? t(letters === 1 ? 'home.sealed.letter_one' : 'home.sealed.letter_other', { count: letters }) : t('home.sealed.request');
  return (
    <Press onPress={onOpen} style={styles.row} accessibilityLabel={text} accessibilityHint={t('home.sealed.open')} testID="sealed">
      <View style={styles.icon}><Ionicons name="lock-closed" size={18} color={colors.violetDeep} /></View>
      <Txt variant="label" color="textStrong" style={{ flex: 1 }}>{text}</Txt>
      <Badge count={letters + requests} tone="pink" />
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Press>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: colors.violetSoft },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
}));
