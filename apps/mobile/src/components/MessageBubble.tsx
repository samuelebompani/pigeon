import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Message, PigeonStyle, PublicUser } from '@pigeon/shared';
import { colors, fonts, radius } from '../theme';
import { useI18n } from '../i18n';
import { formatTime } from '../format';
import { Pip } from './Pip';

type Props = {
  message: Message;
  myId: number;
  partner: PublicUser;
  pigeonName: string | null;
  pigeonStyle: Partial<PigeonStyle> | null;
  partnerReadMessageId: number;
  showTicks: boolean;
  onLongPress: (message: Message) => void;
  onReact: (message: Message, emoji: string) => void;
};

export function MessageBubble({
  message,
  myId,
  partner,
  pigeonName,
  pigeonStyle,
  partnerReadMessageId,
  showTicks,
  onLongPress,
  onReact,
}: Props) {
  const { t } = useI18n();
  const isMine = message.userId === myId;
  const isPigeon = message.userId === null;
  const removed = Boolean(message.deletedAt);

  const nameFor = (userId: number | null): string => {
    if (userId === null) return pigeonName ?? 'Pip';
    if (userId === myId) return t('common.you');
    return partner.username;
  };

  const meta = (
    <View style={styles.metaRow}>
      {message.editedAt && !removed ? (
        <Text style={[styles.metaText, isMine && !message.sticker ? styles.metaMine : null]}>
          {t('chat.edited')}
        </Text>
      ) : null}
      <Text style={[styles.metaText, isMine && !message.sticker ? styles.metaMine : null]}>
        {formatTime(message.createdAt)}
      </Text>
      {isMine && showTicks ? (
        <Text
          style={[
            styles.ticks,
            partnerReadMessageId >= message.id ? styles.ticksRead : null,
            isMine && !message.sticker ? styles.metaMine : null,
          ]}
        >
          {partnerReadMessageId >= message.id ? '✓✓' : '✓'}
        </Text>
      ) : null}
    </View>
  );

  const reactions = message.reactions.length > 0 ? (
    <View style={[styles.reactions, isMine ? styles.reactionsMine : null, isPigeon ? styles.reactionsPigeon : null]}>
      {message.reactions.map((reaction) => (
        <Pressable
          key={reaction.emoji}
          onPress={() => onReact(message, reaction.emoji)}
          accessibilityRole="button"
          accessibilityLabel={`${t('chat.reactions')}: ${reaction.emoji}`}
          style={[styles.reactionChip, reaction.mine ? styles.reactionChipMine : null]}
        >
          <Text style={styles.reactionText}>
            {reaction.emoji}
            {reaction.count > 1 ? ` ${reaction.count}` : ''}
          </Text>
        </Pressable>
      ))}
    </View>
  ) : null;

  // --- Removed message placeholder ---
  if (removed) {
    return (
      <View style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}>
        <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs, styles.removedBubble]}>
          <Text style={styles.removedText}>{t('chat.deleted')}</Text>
          {meta}
        </View>
      </View>
    );
  }

  // --- Pigeon coo: centred, framed as the shared pet speaking ---
  if (isPigeon) {
    return (
      <View style={styles.pigeonWrap}>
        <Pressable
          onLongPress={() => onLongPress(message)}
          delayLongPress={280}
          style={styles.pigeonRow}
          accessibilityRole="button"
        >
          <Pip animation="coo" size={44} style={pigeonStyle} />
          <View style={styles.pigeonBubble}>
            <Text style={styles.pigeonName}>{pigeonName ?? 'Pip'}</Text>
            <Text style={styles.pigeonText}>{message.content}</Text>
          </View>
        </Pressable>
        {reactions}
      </View>
    );
  }

  // --- Sticker: big animated Pip, no classic bubble ---
  if (message.sticker) {
    const stickerKey = `sticker.${message.sticker}`;
    return (
      <View style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}>
        <View style={{ maxWidth: '78%', alignItems: isMine ? 'flex-end' : 'flex-start' }}>
          <Pressable
            onLongPress={() => onLongPress(message)}
            delayLongPress={280}
            style={[styles.stickerCard, isMine ? styles.stickerCardMine : styles.stickerCardTheirs]}
            accessibilityRole="button"
            accessibilityLabel={t(stickerKey)}
          >
            <Pip animation={message.sticker as never} size={124} style={pigeonStyle} />
            <Text style={styles.stickerLabel}>{t(stickerKey)}</Text>
            {meta}
          </Pressable>
          {reactions}
        </View>
      </View>
    );
  }

  // --- Text bubble ---
  const reply = message.replyTo;
  return (
    <View style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}>
      <View style={{ maxWidth: '82%', alignItems: isMine ? 'flex-end' : 'flex-start' }}>
        <Pressable
          onLongPress={() => onLongPress(message)}
          delayLongPress={280}
          style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs]}
          accessibilityRole="button"
        >
          {reply ? (
            <View style={[styles.quote, isMine ? styles.quoteMine : styles.quoteTheirs]}>
              <Text style={[styles.quoteName, isMine ? styles.quoteNameMine : null]} numberOfLines={1}>
                {nameFor(reply.userId)}
              </Text>
              <Text
                style={[styles.quoteText, isMine ? styles.quoteTextMine : null]}
                numberOfLines={2}
              >
                {reply.deleted
                  ? t('chat.deleted')
                  : reply.sticker
                    ? t(`sticker.${reply.sticker}`)
                    : reply.content}
              </Text>
            </View>
          ) : null}
          <Text style={[styles.text, isMine ? styles.textMine : styles.textTheirs]} selectable={Platform.OS === 'web'}>
            {message.content}
          </Text>
          {meta}
        </Pressable>
        {reactions}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, marginVertical: 3, flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: {
    borderRadius: 20,
    paddingHorizontal: 13,
    paddingTop: 8,
    paddingBottom: 6,
    maxWidth: '100%',
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 6,
  },
  bubbleTheirs: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { fontSize: 15, lineHeight: 21, fontFamily: fonts.regular },
  textMine: { color: colors.white },
  textTheirs: { color: colors.textStrong },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, marginTop: 3 },
  metaText: { fontFamily: fonts.mono, fontSize: 10, color: colors.faint },
  metaMine: { color: 'rgba(255,255,255,0.72)' },
  ticks: { fontFamily: fonts.mono, fontSize: 10, color: colors.faint },
  ticksRead: { color: '#9be0cf' },
  quote: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  quoteMine: { backgroundColor: 'rgba(255,255,255,0.14)', borderLeftColor: 'rgba(255,255,255,0.65)' },
  quoteTheirs: { backgroundColor: colors.surface2, borderLeftColor: colors.primary },
  quoteName: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.primaryDeep, marginBottom: 1 },
  quoteNameMine: { color: 'rgba(255,255,255,0.9)' },
  quoteText: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 18 },
  quoteTextMine: { color: 'rgba(255,255,255,0.85)' },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -4, marginLeft: 8, marginRight: 4 },
  reactionsMine: { justifyContent: 'flex-end', marginLeft: 4, marginRight: 8 },
  reactionsPigeon: { justifyContent: 'center', marginLeft: 0, marginRight: 0, marginTop: 2 },
  reactionChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionChipMine: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  reactionText: { fontSize: 12.5, color: colors.textStrong },
  pigeonWrap: { alignItems: 'center', marginVertical: 4, paddingHorizontal: 12 },
  pigeonRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '86%' },
  pigeonBubble: {
    backgroundColor: colors.woodPale,
    borderWidth: 1,
    borderColor: colors.woodSoft,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexShrink: 1,
  },
  pigeonName: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.wood,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 1,
  },
  pigeonText: { fontFamily: fonts.mono, fontSize: 13, color: colors.woodStrong, lineHeight: 18 },
  stickerCard: {
    borderRadius: radius.xl,
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 6,
    alignItems: 'center',
    borderWidth: 1,
  },
  stickerCardMine: { backgroundColor: colors.primarySoft, borderColor: '#d3e0ea' },
  stickerCardTheirs: { backgroundColor: colors.surface, borderColor: colors.border },
  stickerLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    marginTop: -8,
    marginBottom: 2,
  },
  removedBubble: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  removedText: { fontFamily: fonts.regular, fontStyle: 'italic', fontSize: 14, color: colors.faint },
});
