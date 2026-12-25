import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { ConversationV2 } from '@pigeon/shared';
import { EmptyArt, PipPoster } from '../art';
import { chats, chatTitle, displayName, groups, isMuted, useHome, useOnline, useSecretChats, useSettings } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { openChat } from '../navigation';
import {
  KEYBOARD_DISMISS,
  EmptyState, IconButton, ListRow, makeStyles, Menu, Press, SearchField, SkeletonRows, Txt, useDialog, useTheme, useWide,
  type ListPaneProps, useHardwareBack,
} from '../ui';
import { ChatRow } from './ChatRow';
import { personalLink } from './links';
import { filterChats, FILTERS, matchChats, muteUntil, parseLookup, sealedNews, type ChatFilter } from './logic';
import { Notices } from './Notices';
import { Requests } from './Requests';
import { SealedLetters } from './SealedLetters';
import { ShareCard } from './ShareCard';
import { SwipeRow } from './SwipeRow';
import { useAction } from './useAction';

type Target = { chat: ConversationV2; anchor: { x: number; y: number } | null };

/** The chats. Fills the phone's first tab, and the left side of wide windows. */
export function ChatList({ selectedChatId }: Partial<ListPaneProps>) {
  const pane = selectedChatId !== undefined;
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const styles = useStyles();
  const { colors, shadow } = useTheme();
  const wide = useWide();
  const online = useOnline();
  const sealed = sealedNews(useSecretChats().chats);
  const waiting = sealed.letters + sealed.requests > 0;
  const home = useHome();
  const { me } = useSettings();
  const dialog = useDialog();
  const { run } = useAction();
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [query, setQuery] = useState('');
  const focused = useIsFocused();
  const [pulling, setPulling] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [muting, setMuting] = useState<Target | null>(null);
  const [adding, setAdding] = useState<{ x: number; y: number } | null | false>(false);
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const offline = useSettled(!online, 2500); // a reconnection of a moment is not worth a banner

  // Like leaving a search: only the next Back closes the app.
  useHardwareBack(query !== '' && focused, () => setQuery(''));

  const text = query.trim();
  const rows = useMemo(
    () => (text ? matchChats(home.conversations, text) : filterChats(home.conversations, filter)),
    [home.conversations, filter, text],
  );
  const counts = useMemo(() => ({
    unread: filterChats(home.conversations, 'unread').length, archived: filterChats(home.conversations, 'archived').length,
    groups: filterChats(home.conversations, 'groups').length, all: 0,
  }), [home.conversations]);
  // The last archived chat went back: do not leave people in an empty drawer they cannot see any more.
  useEffect(() => {
    if (filter === 'archived' && counts.archived === 0) setFilter('all');
  }, [filter, counts.archived]);

  const open = useCallback((chat: ConversationV2) => {
    if (chat.settings.markedUnread) chats.markRead(chat.chatId); // it may already be open beside the list
    openChat(router, chat.chatId);
  }, [router]);
  const openNest = useCallback((chat: ConversationV2) => router.navigate(`/nest/${chat.chatId}` as never), [router]);
  const openMenu = useCallback((chat: ConversationV2, anchor: Target['anchor']) => setTarget({ chat, anchor }), []);
  const pin = useCallback((chat: ConversationV2) => void run('pin', () => chats.pinToTop(chat.chatId, !chat.settings.pinned)), [run]);
  const archive = useCallback((chat: ConversationV2) => void run(
    'archive', () => chats.archive(chat.chatId, !chat.settings.archived),
    t(chat.settings.archived ? 'home.menu.unarchived' : 'home.menu.archived'),
  ), [run, t]);
  const read = (chat: ConversationV2) => void run('read', async () => {
    await chats.reload(chat.chatId); // marking as read needs to know the newest message
    chats.markRead(chat.chatId);
  });
  const leave = async (chat: ConversationV2) => {
    if (await dialog.confirm({ title: t('groups.leave.title', { title: chatTitle(chat) }), body: t('groups.leave.body'), confirmLabel: t('groups.leave'), danger: true })) {
      await run('leave', () => groups.leave(chat.chatId), t('groups.left'));
    }
  };
  const refresh = async () => {
    setPulling(true);
    await run('refresh', home.refresh);
    setPulling(false);
  };

  if (!me) return null;
  const lookup = parseLookup(text);
  const firstRun = home.loaded && home.conversations.length === 0;
  const empty = home.conversations.length + home.incoming.length + home.outgoing.length === 0;

  const header = (
    <View>
      {!text ? <Notices me={me} quiet={waiting} chatCount={home.conversations.length} /> : null}
      {!text ? <SealedLetters onOpen={() => router.navigate('/secret' as never)} /> : null}
      {!text && filter === 'all' ? <Requests incoming={home.incoming} outgoing={home.outgoing} compact={home.conversations.length > 0} onOpen={(id) => openChat(router, id)} /> : null}
      {!firstRun && !text ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityRole="tablist" style={{ flexGrow: 0 }}>
          {FILTERS.filter((key) => key !== 'archived' || counts.archived > 0).map((key) => {
            const active = filter === key;
            return (
              <Press
                key={key} onPress={() => setFilter(key)} feedback="select" accessibilityRole="tab" aria-selected={active}
                accessibilityState={{ selected: active }} hitSlop={6}
                style={[styles.chip, active ? { backgroundColor: colors.pink, borderColor: colors.pink } : null]}
              >
                <Txt variant="label" color={active ? 'onPink' : 'muted'}>
                  {t(`home.filter.${key}`)}{key !== 'all' && key !== 'groups' && counts[key] ? ` ${counts[key]}` : ''}
                </Txt>
              </Press>
            );
          })}
        </ScrollView>
      ) : null}
      {text ? (
        <View style={{ paddingHorizontal: 6 }}>
          <ListRow icon="search" title={t('home.find.messages', { text })} chevron onPress={() => router.navigate(`/search?q=${encodeURIComponent(text)}` as never)} />
          {lookup?.kind === 'person' ? (
            <ListRow icon="person-add" title={t('home.find.person', { username: lookup.username })} subtitle={t('home.find.exact')} chevron onPress={() => router.navigate(`/new-chat?u=${lookup.username}` as never)} />
          ) : null}
          {lookup?.kind === 'invite' ? (
            <ListRow icon="people" title={t('home.find.invite')} chevron onPress={() => router.navigate(`/invite/${encodeURIComponent(lookup.code)}` as never)} />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const nothing = !home.loaded && !home.error ? <SkeletonRows count={7} />
    : home.error && home.conversations.length === 0 && !me.needsTermsAcceptance ? (
      <EmptyState art={<EmptyArt kind={online ? 'error' : 'offline'} size={200} />} title={t('home.error.title')} body={errorText(home.error)} action={{ title: t('common.retry'), icon: 'refresh', onPress: () => void home.refresh() }} />
    ) : text ? null
      : firstRun ? (
        empty && !me.needsTermsAcceptance ? (
          <View style={styles.first}>
            <PipPoster pose="fly" size={150} />
            <Txt variant="title" center>{t('home.first.title', { name: displayName(me) })}</Txt>
            <Txt color="muted" center style={{ maxWidth: 330, marginBottom: 8 }}>{t('home.first.body')}</Txt>
            <ShareCard link={personalLink(me.username)} message={t('home.share.message', { username: me.username, url: personalLink(me.username) })} size={150} />
            <ListRow icon="search" title={t('home.first.find')} subtitle={t('home.first.findBody')} chevron onPress={() => router.navigate('/new-chat' as never)} style={{ alignSelf: 'stretch' }} />
          </View>
        ) : null
      ) : (
        <EmptyState
          art={filter === 'unread' ? <PipPoster pose="happy" size={120} /> : <EmptyArt kind="chats" size={180} />} title={t(`home.none.${filter}`)}
          action={filter === 'groups' ? { title: t('home.new.group'), icon: 'people', onPress: () => router.navigate('/new-group' as never) } : undefined}
        />
      );

  const chat = target?.chat;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.top}>
        <Image source={require('../../assets/icon.png')} style={styles.logo} accessibilityIgnoresInvertColors />
        <Txt variant="hero" style={{ flex: 1, fontSize: 25 }}>{t('app.name')}</Txt>
        {pane ? null : <IconButton icon="bookmark-outline" label={t('profile.bookmarks')} onPress={() => router.navigate('/bookmarks' as never)} />}
        <Press
          accessibilityLabel={t('home.new.title')} effect="scale" feedback="tap" testID="new"
          onPress={(event) => setAdding({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
          style={[styles.add, { backgroundColor: colors.primary }, shadow.sm]}
        >
          <Ionicons name="add" size={26} color={colors.onPrimary} />
        </Press>
      </View>
      <View style={styles.search}><SearchField value={query} onChangeText={setQuery} placeholder={t('home.search')} testID="search" /></View>
      {offline ? (
        <View style={styles.offline} accessibilityLiveRegion="polite">
          <Ionicons name="cloud-offline-outline" size={16} color={colors.beakDeep} />
          <Txt variant="small" color="beakDeep" style={{ flex: 1 }}>{t('common.offline')}</Txt>
        </View>
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={(item) => String(item.chatId)}
        renderItem={({ item }) => (
          <SwipeRow
            enabled={!wide}
            left={{ icon: item.settings.pinned ? 'pin-outline' : 'pin', label: t(item.settings.pinned ? 'home.menu.unpin' : 'home.menu.pin'), tone: 'primary', onSwipe: () => pin(item) }}
            right={{ icon: 'archive', label: t(item.settings.archived ? 'home.menu.unarchive' : 'home.menu.archive'), tone: 'pink', onSwipe: () => archive(item) }}
          >
            <ChatRow chat={item} myId={me.id} hour={hour} selected={selectedChatId === item.chatId} onOpen={open} onNest={openNest} onMenu={openMenu} />
          </SwipeRow>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={nothing ?? undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={KEYBOARD_DISMISS}
        initialNumToRender={12}
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={Platform.OS === 'web' ? undefined : <RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} />}
      />

      <Menu
        visible={adding !== false} anchor={adding || null} onClose={() => setAdding(false)} title={t('home.new.title')}
        items={[
          { label: t('home.new.chat'), icon: 'chatbubble-ellipses-outline', onPress: () => router.navigate('/new-chat' as never) },
          { label: t('home.new.group'), icon: 'people-outline', onPress: () => router.navigate('/new-group' as never) },
          { label: t('secret.title'), icon: 'lock-closed-outline', onPress: () => router.navigate('/secret' as never) },
          pane && { label: t('profile.bookmarks'), icon: 'bookmark-outline', onPress: () => router.navigate('/bookmarks' as never) },
        ]}
      />
      <Menu
        visible={target !== null} anchor={target?.anchor} onClose={() => setTarget(null)} title={chat ? chatTitle(chat) : undefined}
        items={chat ? [
          chat.unread > 0 || chat.settings.markedUnread
            ? { label: t('home.menu.read'), icon: 'checkmark-done', onPress: () => read(chat) }
            : chat.settings.markedUnread === false && { label: t('home.menu.unread'), icon: 'ellipse', onPress: () => void run('unread', () => chats.markUnread(chat.chatId)) },
          { label: t(chat.settings.pinned ? 'home.menu.unpin' : 'home.menu.pin'), icon: chat.settings.pinned ? 'pin-outline' : 'pin', onPress: () => pin(chat) },
          isMuted(chat.settings)
            ? { label: t('home.menu.unmute'), icon: 'notifications-outline', onPress: () => void run('mute', () => chats.mute(chat.chatId, null)) }
            : { label: t('home.menu.mute'), icon: 'notifications-off-outline', onPress: () => setMuting(target) },
          { label: t(chat.settings.archived ? 'home.menu.unarchive' : 'home.menu.archive'), icon: 'archive-outline', onPress: () => archive(chat) },
          chat.kind === 'group' && { label: t('groups.info'), icon: 'information-circle-outline', onPress: () => router.navigate(`/group/${chat.chatId}` as never) },
          chat.kind === 'group' && { label: t('groups.leave'), icon: 'exit-outline', danger: true, onPress: () => void leave(chat) },
        ] : []}
      />
      <Menu
        visible={muting !== null} anchor={muting?.anchor} onClose={() => setMuting(null)} title={t('home.mute.title')}
        items={(['hour', 'eight', 'week', 'always'] as const).map((choice) => ({
          label: t(`home.mute.${choice}`),
          onPress: () => muting && void run('mute', () => chats.mute(muting.chat.chatId, muteUntil(choice)), t('home.mute.done')),
        }))}
      />
    </View>
  );
}

/** True only once the value has been true for a while. */
function useSettled(value: boolean, delay: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

const useStyles = makeStyles(({ colors, radius }) => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
  logo: { width: 36, height: 36, borderRadius: 11, marginRight: 4 },
  add: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  search: { paddingHorizontal: 14, paddingBottom: 8 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, backgroundColor: colors.beakSoft },
  filters: { gap: 8, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 8 },
  chip: { minHeight: 34, paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2, justifyContent: 'center' },
  first: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 4 },
}));
