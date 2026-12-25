import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ConversationV2 } from '@pigeon/shared';
import { DeliveryGlyph } from '../art/icons';
import { PipPoster } from '../components/PipPoster';
import {
  chatTitle, displayName, isMuted, useDelivery, useDraft, useMessages, useTyping, type ChatMessage,
} from '../data';
import { formatListTime } from '../format';
import { useI18n } from '../i18n';
import { plainText } from '../chat/text';
import { messagePreview } from '../message-preview';
import { Badge, ChatAvatar, Press, Txt, useTheme } from '../ui';
import { isMentioned, pigeonMood, previewIcon } from './logic';

export type ChatRowProps = {
  chat: ConversationV2;
  myId: number;
  hour: number;
  selected?: boolean;
  onOpen: (chat: ConversationV2) => void;
  onNest: (chat: ConversationV2) => void;
  onMenu: (chat: ConversationV2, anchor: { x: number; y: number } | null) => void;
};

export const ChatRow = React.memo(function ChatRow({ chat, myId, hour, selected, onOpen, onNest, onMenu }: ChatRowProps) {
  const { t, locale } = useI18n();
  const { colors, radius } = useTheme();
  const { messages } = useMessages(chat.chatId);
  const typing = useTyping(chat.chatId);
  const [draft] = useDraft(chat.chatId);
  // Messages still on this device are newer than what the server knows about.
  const tail = messages.at(-1);
  const last: ChatMessage | null = tail && (tail.pending || !chat.lastMessage || tail.id > chat.lastMessage.id)
    ? tail
    : chat.lastMessage ? { ...chat.lastMessage, key: String(chat.lastMessage.id), pending: null } : null;
  const title = chatTitle(chat);
  const muted = isMuted(chat.settings);
  const mentioned = chat.kind === 'group' && isMentioned(messages.length ? messages : last ? [last] : [], chat.unread, myId);
  const mood = pigeonMood(chat.pigeon, hour, Date.parse(chat.awayUntil ?? '') > Date.now());
  const time = last?.createdAt ?? chat.lastActivity;
  const mine = Boolean(last && last.userId === myId && last.authorKind === 'user');
  const who = !last || last.authorKind !== 'user' ? ''
    : mine ? (chat.kind === 'group' ? `${t('common.you')}: ` : '')
      : chat.kind === 'group' && last.author ? `${displayName(last.author).split(' ')[0]}: ` : '';
  const typingText = typing.length === 0 ? null
    : chat.kind === 'direct' ? t('home.row.typing') : t('chat.typing', { username: displayName(typing[0]).split(' ')[0] });
  const preview = last ? `${who}${plainText(messagePreview(last, t))}` : t('home.row.none');
  const icon = last ? previewIcon(last) : null;
  const marked = chat.unread === 0 && Boolean(chat.settings.markedUnread);
  const bold = chat.unread > 0 || marked;
  const label = [
    title, typingText ?? preview, formatListTime(time, locale), chat.unread > 0 ? t('common.unread', { count: chat.unread }) : marked ? t('home.row.marked') : '',
    mentioned ? t('home.row.mention') : '', muted ? t('home.row.muted') : '', chat.settings.pinned ? t('home.row.pinned') : '',
  ].filter(Boolean).join(', ');
  const web = {
    onContextMenu: (event: { preventDefault(): void; nativeEvent: { pageX: number; pageY: number } }) => {
      event.preventDefault();
      onMenu(chat, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
    },
  };
  return (
    <View style={styles.wrap}>
      <Press
        {...(web as object)}
        effect={selected ? 'dim' : 'highlight'}
        onPress={() => onOpen(chat)}
        onLongPress={() => onMenu(chat, null)}
        delayLongPress={300}
        accessibilityLabel={label}
        accessibilityHint={t('home.row.hint')}
        accessibilityState={{ selected: Boolean(selected) }}
        testID={`chat-${chat.chatId}`}
        style={[styles.row, { borderRadius: radius.md }, selected ? { backgroundColor: colors.primarySoft } : null]}
      >
        <ChatAvatar chat={chat} size={52} />
        <View style={styles.text}>
          <View style={styles.line}>
            <Txt variant="heading" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Txt>
            {muted ? <Ionicons name="notifications-off" size={13} color={colors.faint} /> : null}
            {chat.disappearingSeconds > 0 ? <Ionicons name="timer-outline" size={14} color={colors.faint} /> : null}
            <View style={{ flex: 1 }} />
            <Txt variant="caption" color={bold && !muted ? 'primary' : 'faint'}>{formatListTime(time, locale)}</Txt>
          </View>
          <View style={styles.line}>
            {typingText ? (
              <Txt variant="body" color="neckDeep" numberOfLines={1} style={styles.preview}>{typingText}</Txt>
            ) : draft.text.trim() && !bold ? (
              <Txt numberOfLines={1} color="muted" style={styles.preview}>
                <Txt color="beakDeep">{t('home.row.draft')} </Txt>{draft.text.trim()}
              </Txt>
            ) : (
              <>
                {mine && last && !last.deletedAt ? <Delivery chatId={chat.chatId} message={last} /> : null}
                {icon ? <Ionicons name={icon} size={14} color={colors.muted} /> : null}
                <Txt numberOfLines={1} color={bold ? 'text' : 'muted'} style={styles.preview}>{preview}</Txt>
              </>
            )}
            {mentioned ? <Badge label="@" tone="pink" accessibilityLabel={t('home.row.mention')} /> : null}
            <Badge count={chat.unread} tone={muted ? 'neutral' : 'primary'} />
            {marked ? <View testID="marked-unread" style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
            {chat.settings.pinned && !bold ? <Ionicons name="pin" size={14} color={colors.faint} /> : null}
          </View>
        </View>
        <View style={styles.pigeonRoom} />
      </Press>
      {/* Next to the row and not inside it: a button in a button cannot be reached with a keyboard. */}
      <Press
        onPress={() => onNest(chat)}
        effect="scale"
        accessibilityLabel={mood ? t('home.row.nest', { mood: t(`home.mood.${mood.mood}`) }) : t('home.row.adopt')}
        style={styles.pigeon}
      >
        {mood && chat.pigeon ? (
          <>
            <View style={[styles.perch, { backgroundColor: mood.mood === 'hungry' ? colors.woodSoft : mood.mood === 'sleepy' ? colors.violetSoft : colors.pinkSoft }]}>
              <PipPoster pose={mood.pose} style={chat.pigeon.style} stage={chat.pigeon.stage} size={42} crop="bust" />
            </View>
            {mood.mood !== 'calm' && mood.mood !== 'happy' ? (
              <View style={[styles.moodDot, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Ionicons
                  name={mood.mood === 'hungry' ? 'nutrition' : mood.mood === 'sleepy' ? 'moon' : mood.mood === 'away' ? 'mail' : 'time'}
                  size={11} color={mood.mood === 'hungry' ? colors.wood : colors.violet}
                />
              </View>
            ) : null}
          </>
        ) : (
          <View style={[styles.perch, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong }]}>
            <Ionicons name="egg-outline" size={18} color={colors.faint} />
          </View>
        )}
      </Press>
    </View>
  );
});

function Delivery({ chatId, message }: { chatId: number; message: ChatMessage }) {
  const state = useDelivery(chatId, message);
  const { colors } = useTheme();
  // A single feather is drawn at the right of its box, so two and one line up in the chat. Not needed here.
  const single = state === 'sent' || state === 'sending' || state === 'failed';
  return <View testID={`tick-${state}`} style={single ? { marginLeft: -8 } : null}><DeliveryGlyph state={state} size={15} color={colors.faint} readColor={colors.neck} failedColor={colors.red} /></View>;
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 9, minHeight: 72 },
  text: { flex: 1, minWidth: 0, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 22 },
  preview: { flex: 1, minWidth: 0, fontSize: 14.5 },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 5 },
  pigeonRoom: { width: 44 },
  pigeon: { position: 'absolute', right: 12, top: 0, bottom: 0, width: 50, alignItems: 'center', justifyContent: 'center' },
  perch: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  moodDot: { position: 'absolute', right: 0, bottom: 14, width: 18, height: 18, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
