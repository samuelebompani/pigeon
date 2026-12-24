import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSecretChats } from '../../../src/data';
import { formatListTime } from '../../../src/format';
import { useI18n } from '../../../src/i18n';
import type { SecretChatView } from '../../../src/secret/manager';
import { Airmail, Envelope, Facts, ProblemBanner, TrustBadge, usePaper } from '../../../src/secret-ui/Parts';
import { groupChats, isRefused, safeIso } from '../../../src/secret-ui/view';
import { Badge, Button, EmptyState, Header, IconButton, makeStyles, Press, Screen, Txt, useTheme, UserAvatar } from '../../../src/ui';

export default function SecretList() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const paper = usePaper();
  const { status, manager, chats } = useSecretChats();
  const groups = useMemo(() => groupChats(chats), [chats]);
  const [refreshing, setRefreshing] = useState(false);
  const create = () => router.push('/secret/new' as never);
  const refresh = () => {
    setRefreshing(true);
    void Promise.resolve(manager?.sync()).catch(() => undefined).finally(() => setRefreshing(false));
  };
  return (
    <Screen>
      <Header title={t('secret.title')} subtitle={t('secret.subtitle')} right={status === 'ready' ? <IconButton icon="add" label={t('secret.new')} onPress={create} /> : null} />
      <Airmail />
      <ProblemBanner />
      <ScrollView style={paper.root} contentContainerStyle={{ padding: 16, gap: 18, flexGrow: 1 }}
        refreshControl={manager ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.violetDeep} /> : undefined}>
        {status === 'unavailable' ? <EmptyState art={<Envelope mood="broken" />} title={t('secret.unsupported')} body={t('secret.unsupportedBody')} /> : null}
        {status === 'ready' && groups.length === 0 ? (
          <>
            <EmptyState art={<Envelope />} title={t('secret.emptyTitle')} body={t('secret.emptyBody')} action={{ title: t('secret.new'), onPress: create }} />
            <Facts />
          </>
        ) : null}
        {groups.map(({ group, chats: rows }) => (
          <View key={group} style={{ gap: 8 }}>
            <Txt variant="label" color="violetDeep" accessibilityRole="header" style={{ paddingHorizontal: 4 }}>{t(`secret.group.${group}`)}</Txt>
            {rows.map((chat) => <Row key={chat.chatId} chat={chat} onPress={() => router.push(`/secret/${chat.chatId}` as never)} />)}
          </View>
        ))}
        {groups.length > 0 ? <Button title={t('secret.new')} variant="ghost" icon="add" onPress={create} /> : null}
      </ScrollView>
    </Screen>
  );
}

/** Never a word of a letter here: somebody may be looking over the shoulder. */
function Row({ chat, onPress }: { chat: SecretChatView; onPress: () => void }) {
  const { t, locale } = useI18n();
  const styles = useStyles();
  const name = chat.partner.displayName || chat.partner.username;
  const open = chat.status === 'open';
  const text = open ? (chat.unread > 0 ? t('secret.unread', { count: chat.unread }) : !chat.last ? t('secret.row.noLetters') : t(chat.last.mine ? 'secret.row.mine' : 'secret.row.letter'))
    : isRefused(chat) ? t('secret.refusedRow') : t(`secret.row.${chat.status}` as 'secret.row.lost');
  const when = safeIso(chat.last?.arrivedAt ?? Date.parse(chat.createdAt));
  return (
    <Press onPress={onPress} accessibilityLabel={`${name}. ${text}`} style={styles.row} testID={`secret-row-${chat.status}`}>
      <View style={styles.edge} />
      <UserAvatar user={chat.partner} size={46} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Txt variant="heading" numberOfLines={1}>{name}</Txt>
        <Txt variant="small" color={chat.unread > 0 || chat.status === 'incoming' ? 'textStrong' : 'muted'} numberOfLines={2}>{text}</Txt>
        {open ? <TrustBadge chat={chat} /> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 5 }}>
        <Txt variant="caption" color="muted">{when ? formatListTime(when, locale) : ''}</Txt>
        <Badge count={chat.status === 'incoming' ? 1 : chat.unread} tone="violet" />
      </View>
    </Press>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 78, paddingVertical: 11, paddingLeft: 18, paddingRight: 14, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.woodPale, borderWidth: 1, borderColor: colors.woodSoft, ...shadow.sm },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: '#7A6FC4' },
}));
