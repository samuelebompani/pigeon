import React from 'react';
import { View } from 'react-native';
import { pigeonVoiceLine, type ReplyPreviewV2 } from '@pigeon/shared';
import type { Translate } from '../i18n';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Press, Txt } from '../ui';
import { nameColor, useRoom } from './room';
import { plainText } from './text';

export function quoteText(reply: ReplyPreviewV2, t: Translate): string {
  if (reply.deleted) return t('chat.deleted');
  if (reply.voice) return t('chat.preview.voice');
  if (reply.sticker) return `${t('chat.preview.sticker')}: ${t(`sticker.${reply.sticker}`)}`;
  const text = reply.authorKind === 'pigeon' ? pigeonVoiceLine(reply.content, t('common.lang')) : plainText(reply.content);
  if (reply.mediaKind) {
    const label = t(reply.mediaKind === 'image' ? 'chat.preview.photo' : reply.mediaKind === 'video' ? 'chat.preview.video' : 'chat.preview.file');
    return text ? `${label}: ${text}` : label;
  }
  // A postcard in flight has no text here.
  return text || t('chat.quoteEmpty');
}

/** The message being answered, inside a bubble. Tap to go there. */
export function Quote({ reply, mine }: { reply: ReplyPreviewV2; mine: boolean }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { myId, pigeonName, members, actions } = useRoom();
  const name = reply.userId === myId ? t('common.you')
    : reply.authorKind === 'pigeon' ? pigeonName
      : members.find((m) => m.id === reply.userId)?.label ?? reply.authorName ?? t('chat.someone');
  const tint = mine ? colors.onBubbleMine : colors[reply.userId ? nameColor(reply.userId) : 'beakDeep'];
  return (
    <Press
      onPress={() => actions.jumpTo(reply.id)}
      accessibilityLabel={t('chat.jumpToMessage')}
      testID="quote"
      style={{
        borderRadius: 11, borderLeftWidth: 3, borderLeftColor: mine ? colors.pink : tint, paddingHorizontal: 9, paddingVertical: 5, minHeight: 44,
        justifyContent: 'center', marginBottom: 5, backgroundColor: mine ? 'rgba(255,255,255,0.14)' : colors.surface3,
      }}
    >
      <Txt variant="caption" numberOfLines={1} style={{ color: tint }}>{name}</Txt>
      <Txt variant="small" numberOfLines={2} style={{ color: mine ? colors.onBubbleMineMuted : colors.muted }}>{quoteText(reply, t)}</Txt>
    </Press>
  );
}
