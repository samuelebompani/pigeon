import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import type { MessageV2 } from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import { chatTitle, useChat, useNest, usePresence, type ChatInfo } from '../data';
import { formatLastSeen } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { messagePreview } from '../message-preview';
import { openChat } from '../navigation';
import { useTheme } from '../theme';
import { BottomInset, ChatAvatar, EmptyState, Header, KeyboardScrollView, ListRow, Press, Screen, Section, SkeletonRows, Txt } from '../ui';
import { useChatMenu } from './chat-menu';
import { useGallery } from './Gallery';
import { imageSource } from './MediaBody';
import { ReportSheet, type ReportTarget } from './sheets';
import { plainText } from './text';
import { Viewer } from './Viewer';

export function ChatDetails({ chatId }: { chatId: number }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { info, loading, error, gone, reload } = useChat(chatId);
  useEffect(() => {
    if (gone) router.replace('/home' as never);
  }, [gone, router]);
  return (
    <Screen maxWidth={720}>
      <Header title={t(info?.kind === 'group' ? 'groups.info' : 'chat.contactInfo')} />
      {info ? <Details info={info} /> : loading || gone ? <SkeletonRows /> : <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: () => void reload() }} />}
    </Screen>
  );
}

function Details({ info }: { info: ChatInfo }) {
  const { chatId } = info;
  const { t, tx, locale } = useI18n();
  const { colors, radius } = useTheme();
  const router = useRouter();
  const presence = usePresence(info.partner?.id);
  const { nest } = useNest(chatId);
  const { items } = useGallery(chatId, 'image');
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const name = chatTitle(info);
  const menu = useChatMenu(info, { onReport: () => setReport({ userId: info.partner?.id, name }), onSearch: () => openChat(router, chatId) });
  const pigeon = info.pigeon?.status === 'active' ? info.pigeon : null;
  const { partner } = info;
  const seen = partner ? (presence.online ? t('common.online') : presence.lastSeenAt ? t('chat.lastSeen', { when: formatLastSeen(presence.lastSeenAt, locale) }) : null) : null;
  return (
    <>
      <KeyboardScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
          <ChatAvatar chat={info} size={104} ring />
          <Txt variant="hero" center style={{ marginTop: 6 }}>{name}</Txt>
          <Txt color="muted" center>{[partner ? `@${partner.username}` : info.group ? t('groups.members', { count: info.group.memberCount }) : '', seen].filter(Boolean).join(' · ')}</Txt>
          {partner?.bio || info.group?.description ? <Txt center style={{ maxWidth: 420 }}>{partner?.bio || info.group?.description}</Txt> : null}
        </View>

        {menu.accepted ? (
          <Press
            onPress={() => router.push(`/nest/${chatId}` as never)} accessibilityLabel={pigeon ? t('pigeon.nestTitle', { name: pigeon.name ?? '' }) : t('pigeon.adoptShort')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: radius.lg, backgroundColor: colors.pinkSoft }}
          >
            <PipPoster pose={pigeon ? 'happy' : 'sleep'} size={78} style={pigeon?.style} stage={pigeon?.stage} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="title">{pigeon ? pigeon.name : t('pigeon.adoptShort')}</Txt>
              <Txt variant="small">
                {pigeon ? [nest?.progress ? t('chat.pigeon.level', { level: nest.progress.level }) : '', tx(`pigeon.personality.${pigeon.personality}`)].filter(Boolean).join(' · ') : t('chat.pigeon.empty')}
              </Txt>
            </View>
          </Press>
        ) : null}

        {menu.accepted ? (
          <Section title={t('chat.media')}>
            {items.length ? (
              <View style={{ flexDirection: 'row', gap: 6, padding: 10, overflow: 'hidden' }}>
                {items.slice(0, 5).map((m) => (
                  <Press key={m.id} onPress={() => setViewing(m.id)} accessibilityRole="imagebutton" accessibilityLabel={m.content || t('chat.preview.photo')} style={{ width: 78, height: 78, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surface3 }}>
                    <Image source={imageSource(m.media?.thumbUrl ?? m.media?.url, Boolean(m.media?.thumbUrl))} style={{ width: 78, height: 78 }} contentFit="cover" />
                  </Press>
                ))}
              </View>
            ) : null}
            <ListRow icon="images-outline" title={t('chat.media.all')} chevron onPress={() => router.push(`/chat/${chatId}/media` as never)} />
          </Section>
        ) : null}

        <Section title={t('chat.settings')}>
          {info.pinned ? (
            <ListRow icon="pin-outline" title={t('chat.pinned')} subtitle={plainText(messagePreview(info.pinned as MessageV2, t))} chevron onPress={() => router.navigate(`/chat/${chatId}?msg=${info.pinned?.id}` as never)} />
          ) : null}
          <ListRow
            icon={menu.muted ? 'notifications-off-outline' : 'notifications-outline'} title={t(menu.muted ? 'home.menu.unmute' : 'home.menu.mute')}
            subtitle={menu.muted ? t('home.row.muted') : undefined} onPress={() => (menu.muted ? menu.unmute() : menu.openMute(null))}
          />
          <ListRow
            icon="timer-outline" title={t('chat.disappearingTitle')} subtitle={menu.canTime || info.kind === 'direct' ? tx(`disappearing.${info.disappearingSeconds}`) : `${tx(`disappearing.${info.disappearingSeconds}`)} · ${t('chat.adminsOnly')}`}
            onPress={menu.canTime ? () => menu.openTimer(null) : undefined}
          />
          {info.kind === 'group' ? <ListRow icon="people-outline" title={t('chat.membersAndGroup')} chevron onPress={() => router.push(`/group/${chatId}` as never)} /> : null}
        </Section>

        {info.kind === 'direct' ? (
          <Section>
            <ListRow icon="flag-outline" danger title={t('chat.report', { username: name })} onPress={() => setReport({ userId: info.partner.id, name })} />
            {info.blockedByThem ? null : <ListRow icon="ban-outline" danger={!info.blockedByMe} title={t(info.blockedByMe ? 'chat.unblock' : 'chat.block', { username: name })} onPress={() => void menu.toggleBlock()} />}
          </Section>
        ) : null}
        <BottomInset min={16} />
      </KeyboardScrollView>
      {menu.node}
      <ReportSheet chatId={chatId} target={report} onClose={() => setReport(null)} />
      <Viewer items={[...items].reverse()} startId={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
