import React from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Message, PigeonStyle, PublicUser } from '@pigeon/shared';
import { colors, fonts, radius, shadow } from '../theme';
import { useI18n } from '../i18n';
import { formatTime } from '../format';
import { Pip } from './Pip';
import { VoiceNote } from './VoiceNote';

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
    if (userId === null) return pigeonName ?? t('avatar.pigeon');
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
            <Text style={styles.pigeonName}>{pigeonName ?? t('avatar.pigeon')}</Text>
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
                    : reply.voice
                      ? `🎤 ${t('chat.voice')}`
                      : reply.content}
              </Text>
            </View>
          ) : null}
          {message.forwarded ? (
            <Text style={[styles.forwarded, isMine ? styles.forwardedMine : null]}>
              ↪ {t('chat.forwarded')}
            </Text>
          ) : null}
          {message.voice ? (
            <VoiceNote voice={message.voice} isMine={isMine} />
          ) : (
            <Text style={[styles.text, isMine ? styles.textMine : styles.textTheirs]} selectable={Platform.OS === 'web'}>
              {message.content}
            </Text>
          )}
          {message.linkPreview ? (
            <Pressable
              onPress={() => void Linking.openURL(message.linkPreview!.url)}
              accessibilityRole="link"
              accessibilityLabel={message.linkPreview.title ?? message.linkPreview.url}
              style={[styles.preview, isMine ? styles.previewMine : null]}
            >
              {message.linkPreview.image ? (
                <Image source={{ uri: message.linkPreview.image }} style={styles.previewImage} resizeMode="cover" />
              ) : null}
              <View style={styles.previewBody}>
                {message.linkPreview.siteName ? (
                  <Text style={styles.previewSite} numberOfLines={1}>
                    {message.linkPreview.siteName}
                  </Text>
                ) : null}
                {message.linkPreview.title ? (
                  <Text style={[styles.previewTitle, isMine ? styles.previewTitleMine : null]} numberOfLines={2}>
                    {message.linkPreview.title}
                  </Text>
                ) : null}
                {message.linkPreview.description ? (
                  <Text style={styles.previewDesc} numberOfLines={2}>
                    {message.linkPreview.description}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ) : null}
          {meta}
        </Pressable>
        {reactions}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 14, marginVertical: 3.5, flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: {
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 7,
    maxWidth: '100%',
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 8,
    ...shadow.sm,
  },
  bubbleTheirs: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 8,
    ...shadow.sm,
  },
  text: { fontSize: 15.5, lineHeight: 22, fontFamily: fonts.regular },
  textMine: { color: colors.white },
  textTheirs: { color: colors.textStrong },
  forwarded: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted, marginBottom: 2 },
  preview: {
    marginTop: 6,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  previewMine: { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.28)' },
  previewImage: { width: '100%', height: 110, backgroundColor: colors.surface3 },
  previewBody: { paddingHorizontal: 10, paddingVertical: 8, gap: 1 },
  previewSite: { fontFamily: fonts.mono, fontSize: 9.5, color: colors.primary, textTransform: 'uppercase' },
  previewTitle: { fontFamily: fonts.semibold, fontSize: 13, color: colors.textStrong, lineHeight: 17 },
  previewTitleMine: { color: colors.white },
  previewDesc: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, lineHeight: 16 },
  forwardedMine: { color: 'rgba(255,255,255,0.8)' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, marginTop: 3 },
  metaText: { fontFamily: fonts.mono, fontSize: 10, color: colors.faint },
  metaMine: { color: 'rgba(255,255,255,0.76)' },
  ticks: { fontFamily: fonts.mono, fontSize: 10, color: colors.faint },
  ticksRead: { color: '#A7F3D0' },
  quote: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  quoteMine: { backgroundColor: 'rgba(255,255,255,0.14)', borderLeftColor: 'rgba(255,255,255,0.65)' },
  quoteTheirs: { backgroundColor: colors.primarySoft, borderLeftColor: colors.primary },
  quoteName: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.primaryDeep, marginBottom: 1 },
  quoteNameMine: { color: 'rgba(255,255,255,0.9)' },
  quoteText: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 18 },
  quoteTextMine: { color: 'rgba(255,255,255,0.85)' },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -4, marginLeft: 8, marginRight: 4 },
  reactionsMine: { justifyContent: 'flex-end', marginLeft: 4, marginRight: 8 },
  reactionsPigeon: { justifyContent: 'center', marginLeft: 0, marginRight: 0, marginTop: 2 },
  reactionChip: {
    backgroundColor: colors.surface,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    ...shadow.sm,
  },
  reactionChipMine: { backgroundColor: colors.primarySoft },
  reactionText: { fontSize: 12.5, color: colors.textStrong },
  pigeonWrap: { alignItems: 'center', marginVertical: 5, paddingHorizontal: 12 },
  pigeonRow: { flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '86%' },
  pigeonBubble: {
    backgroundColor: colors.woodPale,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexShrink: 1,
    ...shadow.sm,
  },
  pigeonName: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.wood,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  pigeonText: { fontFamily: fonts.mono, fontSize: 13, color: colors.woodStrong, lineHeight: 18 },
  stickerCard: {
    borderRadius: radius.xl,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 6,
    alignItems: 'center',
    ...shadow.sm,
  },
  stickerCardMine: { backgroundColor: colors.primarySoft },
  stickerCardTheirs: { backgroundColor: colors.surface },
  stickerLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    marginTop: -8,
    marginBottom: 2,
  },
  removedBubble: { backgroundColor: colors.surface2 },
  removedText: { fontFamily: fonts.regular, fontStyle: 'italic', fontSize: 14, color: colors.faint },
});
