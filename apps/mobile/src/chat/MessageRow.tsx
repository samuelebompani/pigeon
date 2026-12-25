import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PipPoster } from '../components/PipPoster';
import { displayName, useMessage, type ChatMessage } from '../data';
import { formatDay } from '../format';
import { pigeonVoice } from '@pigeon/shared';
import { useErrorText, useI18n } from '../i18n';
import { messagePreview } from '../message-preview';
import { fonts, makeStyles, useTheme } from '../theme';
import { BubbleBoundary, haptic, IconButton, Press, Txt, UserAvatar } from '../ui';
import { Bubble, MenuArea } from './Bubble';
import { TOUCH } from './pointer';
import { useRoom } from './room';
import { knowsReactors, type Row } from './rows';

const NATIVE = Platform.OS !== 'web';

/** One line of the conversation: separators, avatar, bubble and reactions. Renders again only when its own message changes. */
export const MessageRow = React.memo(function MessageRow({ row, highlighted }: { row: Row; highlighted: boolean }) {
  const { t, locale } = useI18n();
  const styles = useStyles();
  return (
    <View style={{ paddingTop: row.first ? 7 : 2 }}>
      {row.day ? (
        <View style={styles.day} accessibilityRole="header"><Txt variant="caption" color="muted">{formatDay(row.day, locale)}</Txt></View>
      ) : null}
      {row.unread ? (
        <View style={styles.unread} testID="unread-line">
          <View style={styles.unreadLine} />
          <Txt variant="caption" color="onPink" style={styles.unreadLabel}>{t('chat.newMessages')}</Txt>
          <View style={styles.unreadLine} />
        </View>
      ) : null}
      <View style={highlighted ? styles.highlighted : null}>
        {row.keys.length === 1 ? <Single row={row} /> : <Album row={row} />}
      </View>
    </View>
  );
});

function Single({ row }: { row: Row }) {
  const { chatId } = useRoom();
  const message = useMessage(chatId, row.key);
  const album = useMemo(() => (message ? [message] : []), [message]);
  return message ? <BubbleBoundary resetKey={message}><Line row={row} album={album} /></BubbleBoundary> : null;
}

/** Hooks cannot run in a loop, so each photo reports its message up; albums hold ten at most. */
function Album({ row }: { row: Row }) {
  const { chatId } = useRoom();
  const slots = Array.from({ length: 10 }, (_, i) => row.keys[i] ?? '');
  const found = [
    useMessage(chatId, slots[0]), useMessage(chatId, slots[1]), useMessage(chatId, slots[2]), useMessage(chatId, slots[3]),
    useMessage(chatId, slots[4]), useMessage(chatId, slots[5]), useMessage(chatId, slots[6]), useMessage(chatId, slots[7]),
    useMessage(chatId, slots[8]), useMessage(chatId, slots[9]),
  ];
  const album = found.filter((m): m is ChatMessage => Boolean(m?.media));
  return album.length > 0 ? <BubbleBoundary resetKey={row}><Line row={row} album={album} /></BubbleBoundary> : null;
}

function Line({ row, album }: { row: Row; album: ChatMessage[] }) {
  const [message] = album;
  const { myId, isGroup, canAct, actions } = useRoom();
  const styles = useStyles();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [hovered, setHovered] = useState(false);
  if (message.authorKind === 'system') return <SystemLine message={message} />;
  if (message.authorKind === 'pigeon') return <Coo message={message} />;

  const mine = message.userId === myId;
  const showsAuthor = isGroup && !mine;
  const failed = album.find((m) => m.pending?.state === 'failed');
  const unsaved = !failed && album.some((m) => m.pending?.unsaved);
  const usable = canAct && !message.deletedAt && !message.pending;
  const hover = TOUCH ? null : { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) };
  // Rows only pay for these buttons while the mouse is on them; the right click works from the keyboard too.
  const tools = hovered && !message.pending ? (
    <View style={styles.tools} testID="hover-tools">
      {usable ? <IconButton icon="happy-outline" label={t('chat.react')} size={34} iconSize={18} onPress={() => actions.pickReaction(message)} /> : null}
      {usable ? <IconButton icon="arrow-undo-outline" label={t('chat.reply')} size={34} iconSize={18} onPress={() => actions.reply(message)} /> : null}
      <MoreButton message={message} />
    </View>
  ) : null;
  return (
    <View {...(hover as object)} testID={mine ? 'row-mine' : 'row-theirs'}>
      <SwipeToReply enabled={usable} onReply={() => actions.reply(message)}>
        <View style={[styles.line, mine ? styles.lineMine : null]}>
          {mine ? tools : null}
          {showsAuthor ? (
            <View style={styles.avatar}>{row.last && message.author ? <UserAvatar user={message.author} size={30} /> : null}</View>
          ) : null}
          <View style={{ flexShrink: 1, alignItems: mine ? 'flex-end' : 'flex-start' }}>
            <Bubble
              album={album} mine={mine} first={row.first} last={row.last}
              author={showsAuthor && row.first && message.userId ? { id: message.userId, name: message.author ? displayName(message.author) : t('chat.someone') } : null}
            />
            {album.length === 1 ? <Reactions message={message} mine={mine} /> : null}
            {failed ? (
              <View style={styles.failed}>
                <Ionicons name="alert-circle" size={15} color={styles.failedText.color} />
                <Txt variant="caption" style={[styles.failedText, { flexShrink: 1 }]}>
                  {failed.pending?.errorCode ? errorText({ code: failed.pending.errorCode }) : t('chat.delivery.failed')}
                </Txt>
                <Press onPress={() => album.forEach((m) => m.pending?.state === 'failed' && actions.retry(m))} hitSlop={12} accessibilityLabel={t('common.retry')} testID="retry">
                  <Txt variant="label" color="primary">{t('common.retry')}</Txt>
                </Press>
                <Press onPress={() => album.forEach((m) => m.pending?.state === 'failed' && actions.discard(m))} hitSlop={12} accessibilityLabel={t('common.delete')} testID="discard">
                  <Txt variant="label" color="red">{t('common.delete')}</Txt>
                </Press>
              </View>
            ) : null}
            {unsaved ? <Txt variant="caption" color="muted" style={{ maxWidth: 280, marginTop: 3 }}>{t('chat.delivery.unsaved')}</Txt> : null}
          </View>
          {mine ? null : tools}
        </View>
      </SwipeToReply>
    </View>
  );
}

function MoreButton({ message }: { message: ChatMessage }) {
  const { actions } = useRoom();
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <Press
      onPress={(event) => actions.openMenu(message, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
      effect="highlight"
      accessibilityLabel={t('common.more')}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name="ellipsis-horizontal" size={18} color={colors.textStrong} />
    </Press>
  );
}

function Reactions({ message, mine, centered }: { message: ChatMessage; mine: boolean; centered?: boolean }) {
  const styles = useStyles();
  const { t } = useI18n();
  const { actions, canAct } = useRoom();
  if (message.reactions.length === 0) return null;
  return (
    <View style={[styles.reactions, { justifyContent: centered ? 'center' : mine ? 'flex-end' : 'flex-start' }]}>
      {message.reactions.map((r) => (
        <Press
          key={r.emoji}
          onPress={canAct ? () => actions.react(message, r.emoji) : undefined}
          onLongPress={knowsReactors(message) ? () => actions.openReactors(message) : undefined}
          disabled={!canAct && !knowsReactors(message)}
          feedback="select"
          effect="scale"
          hitSlop={7}
          accessibilityLabel={t('chat.reactionCount', { emoji: r.emoji, count: r.count })}
          accessibilityState={{ selected: r.mine }}
          style={[styles.reaction, r.mine ? styles.reactionMine : null]}
          testID="reaction"
        >
          <Text style={[styles.reactionText, r.mine ? styles.reactionTextMine : null]}>{r.count > 1 ? `${r.emoji} ${r.count}` : r.emoji}</Text>
        </Press>
      ))}
    </View>
  );
}

function SystemLine({ message }: { message: ChatMessage }) {
  const styles = useStyles();
  const { t } = useI18n();
  const party = message.system?.kind === 'pigeon_adopted' || message.system?.kind === 'pigeon_level';
  return (
    <View style={[styles.system, party ? styles.party : null]}>
      <Txt variant="caption" center color={party ? 'pinkDeep' : 'muted'}>{messagePreview(message, t)}</Txt>
    </View>
  );
}

/** The pigeon's sound and what it is doing: in the middle, in its own colours, never mistaken for a person. */
function Coo({ message }: { message: ChatMessage }) {
  const styles = useStyles();
  const { pigeonName, pigeonStyle, pigeonStage, actions } = useRoom();
  const { locale } = useI18n();
  const { sound, gesture } = pigeonVoice(message.content, locale);
  return (
    <View style={styles.coo} testID="coo">
      <MenuArea message={message} style={styles.cooRow}>
        <Press onPress={actions.openNest} accessibilityLabel={pigeonName} style={{ marginRight: -4, zIndex: 1 }}>
          <PipPoster pose="coo" size={58} style={pigeonStyle} stage={pigeonStage} />
        </Press>
        <View style={styles.cooBubble}>
          <Txt variant="caption" color="beakDeep">{pigeonName}</Txt>
          <Txt color="onBubblePigeon" style={{ fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20 }}>{sound}</Txt>
          {gesture ? <Txt variant="small" color="onBubblePigeon" style={{ fontStyle: 'italic', opacity: 0.85 }}>{gesture}</Txt> : null}
        </View>
      </MenuArea>
      <Reactions message={message} mine={false} centered />
    </View>
  );
}

const REPLY_AT = 58;

/** Drag a message to the right to answer it. Vertical scrolling and the edge "back" gesture keep working. */
function SwipeToReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: React.ReactNode }) {
  const { colors } = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const latest = useRef({ enabled, onReply, armed: false });
  latest.current.enabled = enabled;
  latest.current.onReply = onReply;
  const pan = useMemo(() => {
    const back = () => Animated.spring(x, { toValue: 0, bounciness: 6, useNativeDriver: NATIVE }).start();
    return PanResponder.create({
      // x0 is not known before the gesture is ours, so the start is worked out from where the finger is now.
      onMoveShouldSetPanResponder: (_, g) => latest.current.enabled && g.dx > 14 && g.dx > Math.abs(g.dy) * 2.2 && g.moveX - g.dx > 28,
      onPanResponderMove: (_, g) => {
        const armed = g.dx > REPLY_AT;
        if (armed && !latest.current.armed) haptic('tap');
        latest.current.armed = armed;
        x.setValue(Math.max(0, Math.min(84, g.dx * 0.8)));
      },
      onPanResponderRelease: (_, g) => {
        latest.current.armed = false;
        back();
        if (g.dx > REPLY_AT) latest.current.onReply();
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => {
        latest.current.armed = false;
        back();
      },
    });
  }, [x]);
  if (!TOUCH) return <>{children}</>;
  const shown = x.interpolate({ inputRange: [0, 20, 46], outputRange: [0, 0, 1], extrapolate: 'clamp' });
  return (
    <View {...pan.panHandlers} style={touchScroll}>
      <Animated.View style={[swipe.icon, { opacity: shown, transform: [{ scale: shown }], backgroundColor: colors.pink }]} pointerEvents="none">
        <Ionicons name="arrow-undo" size={17} color={colors.onPink} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}
// Browsers: vertical drags stay theirs, horizontal ones come to us.
const touchScroll = (Platform.OS === 'web' ? { touchAction: 'pan-y' } : null) as object | null;
const swipe = StyleSheet.create({
  icon: { position: 'absolute', left: 10, top: '50%', marginTop: -16, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  day: { alignSelf: 'center', marginVertical: 10, paddingHorizontal: 12, paddingVertical: 4, borderRadius: radius.full, backgroundColor: colors.surface, ...shadow.sm },
  unread: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10, paddingHorizontal: 14 },
  unreadLine: { flex: 1, height: 1, backgroundColor: colors.pinkStrong, opacity: 0.6 },
  unreadLabel: { backgroundColor: colors.pink, borderRadius: radius.full, paddingHorizontal: 11, paddingVertical: 3, overflow: 'hidden' },
  highlighted: { backgroundColor: colors.pinkSoft, borderRadius: 14 },
  line: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 10 },
  lineMine: { justifyContent: 'flex-end' },
  avatar: { width: 36, height: 30 },
  tools: { flexDirection: 'row', alignSelf: 'center', marginHorizontal: 4, borderRadius: 18, backgroundColor: colors.surface, ...shadow.sm },
  failed: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 9, marginTop: 4, minHeight: 28, maxWidth: 320 },
  failedText: { color: colors.red },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -5, paddingHorizontal: 8, zIndex: 2 },
  reaction: {
    minHeight: 27, minWidth: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 14,
    backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border,
  },
  reactionMine: { backgroundColor: colors.pinkSoft, borderColor: colors.pinkStrong },
  reactionText: { fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 18, color: colors.muted },
  reactionTextMine: { color: colors.pinkDeep },
  system: { alignSelf: 'center', marginVertical: 5, marginHorizontal: 24, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: colors.surface3 },
  party: { backgroundColor: colors.pinkSoft },
  coo: { alignItems: 'center', marginVertical: 5, paddingHorizontal: 14 },
  cooRow: { flexDirection: 'row', alignItems: 'flex-end', maxWidth: 380 },
  cooBubble: {
    flexShrink: 1, backgroundColor: colors.bubblePigeon, borderRadius: 20, borderBottomLeftRadius: 5, paddingHorizontal: 14, paddingTop: 7, paddingBottom: 9,
    borderWidth: 1.5, borderColor: colors.beak, borderStyle: 'dashed',
  },
}));
