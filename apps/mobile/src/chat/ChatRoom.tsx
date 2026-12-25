import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { MessageV2 } from '@pigeon/shared';
import { ChatWallpaper } from '../art';
import { FlyingPip, type FlyingPipHandle, type PerchRect } from '../components/FlyingPip';
import { PipPoster } from '../components/PipPoster';
import {
  chats, chatTitle, displayName, isMuted, messages as letters, useChat, useDraft, useMarkRead, useMessages, useSettings, useTyping,
  type ChatInfo, type ChatMessage, type OutgoingMessage,
} from '../data';
import { useErrorText, useI18n } from '../i18n';
import { useAppVisible } from '../lifecycle';
import { goBack, toChatList } from '../navigation';
import { setFocusChat, useRealtime } from '../realtime';
import { copyText } from '../share';
import { makeStyles, useTheme } from '../theme';
import {
  BottomInset, EmptyState, Header, KeyboardArea, Press, Screen, SkeletonRows, Txt, useDialog, useToast, type MenuItem, useBackCloses, useEscape, useHardwareBack,
} from '../ui';
import { ChatHeader, Gate, PinnedBar, SearchBar } from './ChatBars';
import { Composer } from './Composer';
import { useChatMenu } from './chat-menu';
import { Flourish, type FlourishHandle } from './Flourish';
import type { MessageListHandle } from './list-types';
import { MessageList } from './MessageList';
import { MessageRow } from './MessageRow';
import { PigeonStrip } from './PigeonStrip';
import { RoomContext, useRoom, type Anchor, type Room, type RoomActions } from './room';
import { buildRows, formatLeft, type Row } from './rows';
import { knowsReactors } from './rows';
import { ForwardSheet, MessageInfoSheet, MessageMenu, ReactionSheet, ReactorsSheet, ReportSheet, VotersSheet, type ReportTarget } from './sheets';
import type { MentionTarget } from './text';
import { Viewer } from './Viewer';

/** Reached with the arrows: after the menu the focus goes back to that message and not to the text field. */
const onRowByKeyboard = () => Platform.OS === 'web' && Boolean(document.activeElement?.matches('[data-row]:focus-visible'));

const HIGHLIGHT_MS = 1900;
/** The cached copy shows first; for this long the server may still correct where the unread messages begin. */
const OPENING_MS = 5000;

export function ChatScreen({ chatId }: { chatId: number }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { showToast } = useToast();
  const { info, loading, error, gone, reload } = useChat(chatId);
  const { me } = useSettings();
  const left = useRef(false);
  useEffect(() => {
    if (!gone || left.current) return;
    left.current = true;
    showToast(t('error.chat.not_found'), { tone: 'error' });
    toChatList(router);
  }, [gone, router, showToast, t]);
  if (!info || !me) {
    return (
      <Screen maxWidth={1100}>
        <Header title={t('chat.loadingTitle')} />
        {loading || gone ? <View style={{ padding: 8 }}><SkeletonRows count={7} /></View> : (
          <EmptyState art={<PipPoster pose="sad" size={130} />} title={errorText(error)} action={{ title: t('common.retry'), onPress: () => void reload() }} />
        )}
      </Screen>
    );
  }
  return <Conversation info={info} myId={me.id} />;
}

/** Re-renders every half minute while something counts down. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function Conversation({ info, myId }: { info: ChatInfo; myId: number }) {
  const { chatId } = info;
  const { t, locale } = useI18n();
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const errorText = useErrorText();
  const { showToast, dismissChat } = useToast();
  const { confirm } = useDialog();
  const window = useWindowDimensions();
  const focused = useIsFocused();
  const visible = useAppVisible();
  const params = useLocalSearchParams<{ msg?: string }>();
  const { messages, hasMore, loadingOlder, loadOlder, firstUnreadId } = useMessages(chatId);
  const [draft, setDraft] = useDraft(chatId);
  const isGroup = info.kind === 'group';
  const accepted = info.rawStatus === 'accepted' && info.status !== 'blocked';
  const title = chatTitle(info);

  useMarkRead(chatId, focused && visible && accepted);
  useEffect(() => {
    if (!focused) return undefined;
    setFocusChat(chatId);
    dismissChat(chatId);
    return () => setFocusChat(null);
  }, [chatId, focused, dismissChat]);

  // --- Rows -------------------------------------------------------------------------------
  // The line stays where it was when the chat was opened, even once everything has been read.
  const [divider, setDivider] = useState<number | null>(null);
  const openedAt = useRef(Date.now());
  useEffect(() => {
    if (firstUnreadId === null) return;
    const opening = Date.now() - openedAt.current < OPENING_MS;
    setDivider((d) => (d === null || (opening && firstUnreadId > d) ? firstUnreadId : d));
  }, [firstUnreadId]);
  const lastRows = useRef<Row[]>([]);
  const rows = useMemo(() => {
    lastRows.current = buildRows(messages, divider, lastRows.current);
    return lastRows.current;
  }, [messages, divider]);
  const latest = useRef({ messages, rows, info, draft });
  latest.current = { messages, rows, info, draft };

  const list = useRef<MessageListHandle>(null);
  const [atEnd, setAtEnd] = useState(true);
  const seen = useRef<number | null>(null);
  const newest = messages.reduce((id, m) => Math.max(id, m.id), 0);
  if (seen.current === null && newest > 0) seen.current = firstUnreadId !== null ? firstUnreadId - 1 : newest;
  if (atEnd && focused && visible) seen.current = newest;
  const unseen = atEnd ? 0 : messages.filter((m) => m.id > (seen.current ?? 0) && m.userId !== myId && m.authorKind !== 'system').length;

  // --- Going to a message ---------------------------------------------------------------------
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [seeking, setSeeking] = useState(false);
  const goTo = useCallback((id: number, light: boolean): boolean => {
    const message = latest.current.messages.find((m) => m.id === id);
    const row = message && latest.current.rows.find((r) => r.keys.includes(message.key));
    if (!row) return false;
    list.current?.scrollToRow(row.key);
    if (light) setHighlighted(row.key);
    return true;
  }, []);
  useEffect(() => {
    if (!highlighted) return undefined;
    const timer = setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlighted]);
  // Older pages have just arrived: the row exists only after this render.
  useEffect(() => {
    if (target !== null && goTo(target, true)) setTarget(null);
  }, [target, rows, goTo]);
  const jumpTo = useCallback((id: number) => {
    if (goTo(id, true)) return;
    setSeeking(true);
    chats.loadUntil(chatId, id).then((found) => {
      if (found) setTarget(id);
      else showToast(t('chat.messageNotFound'), { tone: 'error' });
    }, () => showToast(t('chat.messageNotFound'), { tone: 'error' })).finally(() => setSeeking(false));
  }, [chatId, goTo, showToast, t]);

  // From search or the saved messages.
  const asked = Number(params.msg) || null;
  const wasAsked = useRef(false);
  useEffect(() => {
    if (!asked) return;
    wasAsked.current = true;
    jumpTo(asked);
    router.setParams({ msg: undefined }); // the same message may be asked for again
  }, [asked, jumpTo, router]);
  // Opening a chat with unread messages starts from the first of them.
  const placed = useRef<number | null>(null);
  useEffect(() => {
    if (divider === null || wasAsked.current || placed.current === divider || Date.now() - openedAt.current > OPENING_MS) return;
    if (goTo(divider, false)) placed.current = divider;
  }, [divider, rows, goTo]);

  const farUnread = divider !== null && hasMore && messages.length > 0 && divider < (messages.find((m) => m.id > 0)?.id ?? 0);

  // --- Replying and editing -----------------------------------------------------------------------
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [replying, setReplying] = useState<ChatMessage | null>(null);
  // The draft remembers what it answers, also after a restart.
  // Always the message as it is now: it may be edited while the answer is being written.
  const wanted = replying?.id ?? draft.replyToId;
  const quoted = wanted === null ? null : messages.find((m) => m.id === wanted && !m.deletedAt) ?? replying;
  const reply = useCallback((message: ChatMessage) => {
    setEditing(null);
    setReplying(message);
    setDraft({ text: latest.current.draft.text, replyToId: message.id });
  }, [setDraft]);
  const cancelReply = useCallback(() => {
    setReplying(null);
    if (latest.current.draft.replyToId !== null) setDraft({ text: latest.current.draft.text, replyToId: null });
  }, [setDraft]);
  const alive = (m: ChatMessage | null) => m !== null && messages.some((x) => x.id === m.id && !x.deletedAt);
  const replyGone = replying !== null && !alive(replying);
  const editGone = editing !== null && !alive(editing);
  useEffect(() => {
    if (replyGone) cancelReply();
    if (editGone) setEditing(null);
  }, [replyGone, editGone, cancelReply]);
  const startEdit = (message: ChatMessage) => {
    cancelReply();
    setEditing(message);
  };
  const editLast = () => {
    const last = [...messages].reverse().find((m) => m.userId === myId && !m.pending && !m.deletedAt);
    if (last?.canEdit) startEdit(last);
  };

  // --- Menu and sheets --------------------------------------------------------------------------------
  const [menu, setMenu] = useState<{ message: ChatMessage; anchor: Anchor; fromKeys: boolean } | null>(null);
  const [reacting, setReacting] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [about, setAbout] = useState<ChatMessage | null>(null);
  const [voters, setVoters] = useState<ChatMessage | null>(null);
  const [reactors, setReactors] = useState<ChatMessage | null>(null);
  // Closed for good when the last reaction goes, or the next one would open it again.
  const reacted = reactors !== null && (messages.find((m) => m.id === reactors.id) ?? reactors).reactions.length > 0;
  useEffect(() => {
    if (reactors && !reacted) setReactors(null);
  }, [reactors, reacted]);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const attempt = useCallback((call: Promise<unknown>, done?: string) => {
    call.then(() => done && showToast(done, { tone: 'success' }), (err: unknown) => showToast(errorText(err), { tone: 'error' }));
  }, [showToast, errorText]);

  const openNest = useCallback(() => router.push(`/nest/${chatId}` as never), [router, chatId]);
  const actions = useMemo<RoomActions>(() => ({
    openMenu: (message, anchor) => setMenu({ message, anchor, fromKeys: onRowByKeyboard() }),
    pickReaction: setReacting,
    react: (message, emoji) => attempt(letters.react(message, emoji)),
    reply, jumpTo,
    openMedia: (message) => (message.pending ? undefined : setViewing(message.id)),
    retry: (message) => void letters.retry(message.pending?.clientId ?? ''),
    discard: (message) => void letters.discard(message.pending?.clientId ?? ''),
    vote: (message, options) => letters.vote(message, options).then(() => true, (err: unknown) => {
      showToast(errorText(err), { tone: 'error' });
      return false;
    }),
    openVoters: setVoters,
    openReactors: setReactors,
    peck: (message) => letters.peckPoll(message).catch((err: unknown) => showToast(errorText(err), { tone: 'error' })),
    openNest,
  }), [attempt, reply, jumpTo, openNest, showToast, errorText]);

  const itemsFor = (message: ChatMessage): Array<MenuItem | null | false> => {
    if (message.pending) {
      return [
        message.pending.state === 'failed' && { label: t('common.retry'), icon: 'refresh', onPress: () => actions.retry(message) },
        message.content ? { label: t('chat.copy'), icon: 'copy-outline', onPress: () => attempt(copyText(message.content), t('chat.copied')) } : null,
        { label: t('chat.discard'), icon: 'trash-outline', danger: true, onPress: () => actions.discard(message) },
      ];
    }
    const mine = message.userId === myId;
    const removed = Boolean(message.deletedAt);
    const pinned = info.pinned?.id === message.id;
    if (removed) return [{ label: t('chat.copy'), icon: 'copy-outline', disabled: true, onPress: () => undefined }];
    const flying = message.postcard !== null && !message.postcard.landed;
    return [
      accepted && { label: t('chat.reply'), icon: 'arrow-undo-outline', onPress: () => reply(message) },
      message.content !== '' && { label: t('chat.copy'), icon: 'copy-outline', onPress: () => attempt(copyText(message.content), t('chat.copied')) },
      accepted && mine && message.canEdit && { label: t('chat.edit'), icon: 'create-outline', onPress: () => startEdit(message) },
      !message.poll && !flying && { label: t('chat.forward'), icon: 'arrow-redo-outline', onPress: () => setForwarding(message) },
      accepted && {
        label: t(pinned ? 'chat.unpinAction' : 'chat.pin'), icon: pinned ? 'pin' : 'pin-outline',
        onPress: () => attempt(chats.pinMessage(chatId, pinned ? null : message.id)),
      },
      {
        label: t(message.bookmarked ? 'chat.unbookmark' : 'chat.bookmark'), icon: message.bookmarked ? 'bookmark' : 'bookmark-outline',
        onPress: () => attempt(letters.bookmark(message), t(message.bookmarked ? 'chat.unbookmarked' : 'chat.bookmarked')),
      },
      message.poll !== null && mine && !message.poll.closed && { label: t('chat.poll.close'), icon: 'lock-closed-outline', onPress: () => attempt(letters.closePoll(message)) },
      knowsReactors(message) && { label: t('chat.reactions'), icon: 'happy-outline', onPress: () => setReactors(message) },
      { label: t('chat.info'), icon: 'information-circle-outline', onPress: () => setAbout(message) },
      !mine && message.authorKind === 'user' && {
        label: t('chat.reportMessage'), icon: 'flag-outline',
        onPress: () => setReport({ messageId: message.id, userId: message.userId ?? undefined, name: message.author ? displayName(message.author) : title }),
      },
      message.canDelete && {
        label: t('common.delete'), icon: 'trash-outline', danger: true,
        onPress: () => void confirm({ title: t('chat.deleteTitle'), body: t('chat.deleteBody'), confirmLabel: t('common.delete'), danger: true })
          .then((yes) => yes && attempt(letters.remove(message))),
      },
    ];
  };

  // --- Pigeon --------------------------------------------------------------------------------------------
  const pigeon = info.pigeon?.status === 'active' ? info.pigeon : null;
  const pigeonName = pigeon?.name ?? t('avatar.pigeon');
  const pip = useRef<FlyingPipHandle>(null);
  const flourish = useRef<FlourishHandle>(null);
  const [flights, setFlights] = useState(0);
  const [holding, setHolding] = useState(false);
  const [perch, setPerch] = useState<PerchRect | null>(null);
  const [air, setAir] = useState<PerchRect | null>(null);
  const [stripTop, setStripTop] = useState(0);
  const roof = useMemo(() => (perch ? { ...perch, y: perch.y + stripTop } : null), [perch, stripTop]);
  // Its free flights stay in the upper half: the newest messages, the ones being read, are never covered.
  const sky = useMemo(() => (air ? { ...air, height: Math.max(Math.min(air.height, 170), air.height * 0.5) } : null), [air]);
  const cards = messages.filter((m) => m.postcard && !m.postcard.landed && !m.deletedAt);
  const flyingCard = cards.find((m) => !m.pending) ?? null;
  const [nestAway, setNestAway] = useState<string | null>(null);
  const awayUntil = flyingCard?.postcard?.arrivesAt ?? nestAway;
  const now = useNow(awayUntil !== null);
  const away = awayUntil ? t('chat.pigeon.away', { left: formatLeft(Date.parse(awayUntil) - now, locale) }) : null;
  const catchLetter = useCallback(() => {
    setHolding(true);
    setTimeout(() => setHolding(false), 1100);
  }, []);
  useRealtime((event) => {
    if (event.type === 'message:new' && event.chatId === chatId && event.message.userId !== myId && event.message.sticker === 'fly') setFlights((n) => n + 1);
  });

  const onSent = (message: OutgoingMessage) => {
    setDivider(null);
    list.current?.scrollToEnd(true);
    if (!pigeon || !roof || !air) return;
    if (message.postcard) void pip.current?.deliver(null, { x: air.x + air.width + 60, y: air.y + 40 }, { carry: 'postcard', returnHome: false });
    else if (message.sticker === 'fly') setFlights((n) => n + 1);
    else if (!away) {
      flourish.current?.play({ x: roof.x + roof.width * 0.75, y: roof.y + roof.height * 0.2 }, { x: air.x + air.width - 26, y: air.y + air.height - 8 });
    }
  };
  const postcardBlock = !pigeon ? t('chat.postcard.needPigeon') : cards.length > 0 || away ? t('chat.postcard.oneAtATime') : null;

  // --- Layout ------------------------------------------------------------------------------------------------
  const [width, setWidth] = useState(0);
  const onListLayout = (event: LayoutChangeEvent) => {
    const { x, y, width: w, height } = event.nativeEvent.layout;
    setWidth(w);
    setAir({ x, y, width: w, height });
  };
  const members = useMemo<MentionTarget[]>(() => {
    const people = info.kind === 'group' ? info.members.map((m) => m.user) : [info.partner];
    return people.map((u) => ({ id: u.id, username: u.username, label: displayName(u) }));
  }, [info]);
  const maxWidth = Math.round(Math.min(540, (width || Math.min(window.width, 700)) * (isGroup ? 0.76 : 0.81)));
  const pigeonStyle = pigeon?.style ?? null;
  const pigeonStage = pigeon?.stage ?? null;
  const room = useMemo<Room>(() => ({
    chatId, myId, isGroup, canAct: accepted, members, pigeonName, pigeonStyle, pigeonStage, maxWidth, actions,
  }), [chatId, myId, isGroup, accepted, members, pigeonName, pigeonStyle, pigeonStage, maxWidth, actions]);

  const renderRow = useCallback((row: Row) => <MessageRow row={row} highlighted={row.key === highlighted} />, [highlighted]);
  const loadMore = useCallback(() => void loadOlder(), [loadOlder]);
  const pictures = useMemo(() => messages.filter((m) => !m.pending && !m.deletedAt && (m.media?.kind === 'image' || m.media?.kind === 'video')), [messages]);
  const chatMenu = useChatMenu(info, { onReport: () => setReport({ userId: info.partner?.id, name: title }), onSearch: () => setSearching(true) });
  useHardwareBack(searching && focused, () => setSearching(false));
  useBackCloses(searching && focused, () => setSearching(false));
  useEscape(searching && focused, () => setSearching(false));
  const openInfo = () => router.push(`/chat/${chatId}/info` as never);

  const head = (
    <View style={styles.head}>
      {hasMore ? <ActivityIndicator size="small" animating={loadingOlder} /> : null}
      {!hasMore && messages.length > 0 ? (
        <View style={styles.start} testID="chat-start">
          <Txt variant="caption" color="muted" center numberOfLines={3}>{t(isGroup ? 'chat.startGroup' : 'chat.start', { name: title })}</Txt>
        </View>
      ) : null}
    </View>
  );
  return (
    <RoomContext.Provider value={room}>
      <Screen maxWidth={1100}>
        <KeyboardArea>
          {searching ? <SearchBar chatId={chatId} onJump={jumpTo} onClose={() => setSearching(false)} />
            : <ChatHeader info={info} onInfo={openInfo} onSearch={() => setSearching(true)} onMenu={chatMenu.open} />}
          <View style={{ flex: 1, minHeight: 0 }}>
            {accepted ? (
              <View onLayout={(e) => setStripTop(e.nativeEvent.layout.y)}>
                <PigeonStrip
                  chatId={chatId} pigeon={info.pigeon} partnerName={isGroup ? t('chat.theOthers') : title} away={away} onAway={setNestAway} onPerch={setPerch}
                  onFly={() => setFlights((n) => n + 1)} onOpenNest={openNest}
                />
              </View>
            ) : null}
            {info.pinned ? <PinnedBar message={info.pinned} onPress={() => jumpTo((info.pinned as MessageV2).id)} onUnpin={() => attempt(chats.pinMessage(chatId, null))} /> : null}
            <View style={{ flex: 1, minHeight: 0 }} onLayout={onListLayout}>
              <ChatWallpaper dark={scheme === 'dark'} background={colors.bg} />
              {messages.length === 0 && !hasMore ? (
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <EmptyState art={<PipPoster pose="coo" size={140} style={pigeonStyle} stage={pigeonStage} />} title={t('chat.emptyTitle')} body={t('chat.noMessages')} />
                </View>
              ) : (
                <MessageList ref={list} rows={rows} renderRow={renderRow} hasMore={hasMore} onLoadOlder={loadMore} onAtEnd={setAtEnd} head={head} tail={<Typing chatId={chatId} />} />
              )}
              {!atEnd ? (
                <Press
                  onPress={() => list.current?.scrollToEnd(true)} effect="scale" style={styles.down} testID="to-bottom"
                  accessibilityLabel={unseen > 0 ? t('chat.toBottomNew', { count: unseen }) : t('chat.toBottom')}
                >
                  <Ionicons name="chevron-down" size={23} color={styles.downIcon.color} />
                  {unseen > 0 ? <View style={styles.count}><Txt variant="caption" color="onPink">{unseen > 99 ? '99+' : unseen}</Txt></View> : null}
                </Press>
              ) : null}
              {/* Too many to load at once: the chat opens at the end, and the first of them is one tap away. */}
              {farUnread && !seeking ? (
                <Press onPress={() => jumpTo(divider as number)} effect="scale" style={styles.seeking} testID="to-first-unread">
                  <Ionicons name="chevron-up" size={16} color={styles.downIcon.color} />
                  <Txt variant="label" color="primaryDeep">{t('chat.toFirstUnread')}</Txt>
                </Press>
              ) : null}
              {seeking ? <View style={styles.seeking} pointerEvents="none"><ActivityIndicator size="small" /><Txt variant="caption">{t('chat.seeking')}</Txt></View> : null}
            </View>
            <FlyingPip
              ref={pip} active={accepted && pigeon !== null && focused} style={pigeonStyle} trigger={flights} dovecote={roof} area={sky}
              personality={pigeon?.personality} hunger={pigeon?.hunger} stage={pigeonStage} carry={holding ? 'letter' : null} away={away !== null}
            />
            <Flourish ref={flourish} onArrive={catchLetter} />
          </View>
          {info.canSend ? (
            <>
              <Composer
                title={title} active={focused && !searching && (menu === null || menu.fromKeys) && viewing === null} editing={editing} replying={quoted} replyIsNew={replying !== null} onEndEdit={() => setEditing(null)} onEditAgain={(message) => setEditing((now) => now ?? message)}
                onCancelReply={cancelReply} onEditLast={editLast} onSent={onSent} postcardBlock={postcardBlock}
              />
              <View style={styles.inset}><BottomInset /></View>
            </>
          ) : <Gate info={info} onLeave={() => goBack(router)} />}
        </KeyboardArea>
      </Screen>

      <MessageMenu
        message={menu?.message ?? null} anchor={menu?.anchor ?? null} items={menu ? itemsFor(menu.message) : []}
        canReact={Boolean(menu && accepted && !menu.message.pending && !menu.message.deletedAt)} onClose={() => setMenu(null)}
        onReact={(emoji) => menu && actions.react(menu.message, emoji)} onMore={() => setReacting(menu?.message ?? null)}
      />
      <ReactionSheet visible={reacting !== null} onClose={() => setReacting(null)} onPick={(emoji) => reacting && actions.react(reacting, emoji)} />
      <ForwardSheet message={forwarding} onClose={() => setForwarding(null)} />
      <MessageInfoSheet message={about} info={info} onClose={() => setAbout(null)} />
      <VotersSheet message={voters ? messages.find((m) => m.id === voters.id) ?? voters : null} info={info} onClose={() => setVoters(null)} />
      <ReactorsSheet message={reactors ? messages.find((m) => m.id === reactors.id) ?? reactors : null} info={info} myId={myId} onClose={() => setReactors(null)} />
      <ReportSheet chatId={chatId} target={report} onClose={() => setReport(null)} />
      <Viewer items={pictures} startId={viewing} onClose={() => setViewing(null)} />
      {chatMenu.node}
    </RoomContext.Provider>
  );
}

function Typing({ chatId }: { chatId: number }) {
  const people = useTyping(chatId);
  const { t } = useI18n();
  const { pigeonStyle, pigeonStage } = useRoom();
  const styles = useStyles();
  if (people.length === 0) return null;
  const text = people.length === 1 ? t('chat.typing', { username: displayName(people[0]) }) : t('chat.typingMany', { count: people.length });
  return (
    <View style={styles.typing} accessibilityLiveRegion="polite" testID="typing">
      <PipPoster pose="peck" size={34} style={pigeonStyle} stage={pigeonStage} />
      <Txt variant="small">{text}</Txt>
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  start: { maxWidth: '88%', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: colors.surface3 },
  head: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  down: {
    position: 'absolute', right: 14, bottom: 14, width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadow.md,
  },
  downIcon: { color: colors.primaryDeep },
  count: { position: 'absolute', top: -7, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pink },
  seeking: { position: 'absolute', top: 12, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.surface, ...shadow.sm },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingTop: 6 },
  inset: { backgroundColor: colors.surface },
}));
