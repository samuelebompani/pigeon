import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessage } from '../data';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Press, Txt } from '../ui';
import { LinkCard } from './LinkCard';
import { FileBody, MediaBody, type MenuEvent } from './MediaBody';
import { Meta, metaLength } from './Meta';
import { PollBody } from './PollBody';
import { PostcardBody } from './PostcardBody';
import { TOUCH } from './pointer';
import { Quote } from './Quote';
import { nameColor, useRoom } from './room';
import { StickerBody } from './StickerBody';
import { bigEmojiSize, TextBody } from './TextBody';
import { VoiceBody } from './VoiceBody';

type Props = {
  /** One message, or the photos of an album. */
  album: ChatMessage[];
  mine: boolean;
  first: boolean;
  last: boolean;
  /** Name above the text, in groups. */
  author: { id: number; name: string } | null;
};

/** Opens the menu with a long press on touch screens and with a right click elsewhere, where text stays selectable. */
export function MenuArea({ message, children, style, label }: {
  message: ChatMessage; children: React.ReactNode; style?: ViewStyle | Array<ViewStyle | null>; label?: string;
}) {
  const { actions } = useRoom();
  const web = {
    dataSet: { menu: '' }, // MessageList.web opens it from the keyboard
    onContextMenu: (event: MenuEvent) => {
      event.preventDefault();
      actions.openMenu(message, TOUCH ? null : { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
    },
  };
  if (!TOUCH) return <View {...(web as object)} style={style}>{children}</View>;
  return (
    <Press
      {...(web as object)}
      onPress={() => undefined}
      onLongPress={() => actions.openMenu(message, null)}
      delayLongPress={280}
      accessibilityRole="none"
      accessibilityHint={label}
      style={[style, noSelect]}
    >
      {children}
    </Press>
  );
}
const noSelect = { userSelect: 'none' } as ViewStyle;

export function Bubble({ album, mine, first, last, author }: Props) {
  const [message] = album;
  const tail = album[album.length - 1];
  const { colors, shadow, scheme } = useTheme();
  const { t } = useI18n();
  const { maxWidth } = useRoom();
  const deleted = Boolean(message.deletedAt);
  const picture = !deleted && (message.media?.kind === 'image' || message.media?.kind === 'video');
  const emoji = deleted || message.media || message.voice || message.poll || message.postcard || message.replyTo || message.linkPreview
    ? null : bigEmojiSize(message.content);
  const meta = (look: 'mine' | 'theirs' | 'photo' | 'plain') => <Meta message={tail} mine={mine} look={look} />;
  const side = mine ? 'mine' : 'theirs';

  const bare = !deleted && (message.sticker || message.postcard || emoji !== null);
  const nameLine = author ? (
    <Txt variant="label" numberOfLines={1} color={nameColor(author.id)} style={picture ? { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 5 } : { marginBottom: 1 }}>
      {author.name}
    </Txt>
  ) : null;

  if (bare) {
    return (
      <MenuArea message={message} style={{ alignItems: mine ? 'flex-end' : 'flex-start', maxWidth }}>
        {nameLine}
        {message.replyTo ? <View style={{ alignSelf: 'stretch', borderRadius: 14, overflow: 'hidden', backgroundColor: mine ? colors.bubbleMine : colors.bubbleTheirs }}><Quote reply={message.replyTo} mine={mine} /></View> : null}
        {message.sticker ? <StickerBody message={message} />
          : message.postcard ? <PostcardBody message={message} mine={mine} width={Math.min(286, maxWidth)} />
            : <Txt style={{ fontSize: emoji ?? 40, lineHeight: (emoji ?? 40) * 1.22, color: colors.textStrong }} accessibilityLabel={message.content}>{message.content.trim()}</Txt>}
        <View style={[styles.plainMeta, { backgroundColor: scheme === 'dark' ? 'rgba(12,23,32,0.72)' : 'rgba(255,255,255,0.78)' }, message.sticker ? { marginTop: -6 } : null]}>
          {message.forwarded ? <Ionicons name="arrow-redo" size={11} color={colors.muted} accessibilityLabel={t('chat.forwarded')} /> : null}
          {meta('plain')}
        </View>
      </MenuArea>
    );
  }

  const corner = 20;
  const joined = 7;
  const shape: ViewStyle = mine
    ? { borderTopRightRadius: first ? corner : joined, borderBottomRightRadius: last ? 5 : joined }
    : { borderTopLeftRadius: first ? corner : joined, borderBottomLeftRadius: last ? 5 : joined };
  const width = picture ? Math.min(maxWidth, album.length > 1 ? 340 : 320) : undefined;
  const text = message.content;
  const editedLabel = t('chat.edited');
  const tailLength = metaLength(message, mine, editedLabel);
  const muted = mine ? colors.onBubbleMineMuted : colors.muted;

  return (
    <MenuArea
      message={message}
      style={[
        styles.bubble, shape, shadow.sm,
        { maxWidth, backgroundColor: mine ? colors.bubbleMine : colors.bubbleTheirs },
        picture ? { padding: 4 } : null, message.pending ? { opacity: 0.88 } : null,
      ] as ViewStyle[]}
    >
      {nameLine}
      {deleted ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <Ionicons name="ban-outline" size={15} color={muted} />
          <Txt style={{ fontStyle: 'italic', color: muted }}>{t(mine ? 'chat.deletedMine' : 'chat.deleted')}</Txt>
          {meta(side)}
        </View>
      ) : (
        <>
          {message.forwarded ? (
            <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }, picture ? { paddingHorizontal: 8, paddingVertical: 2 } : null]}>
              <Ionicons name="arrow-redo" size={12} color={muted} />
              <Txt variant="caption" style={{ color: muted }}>{t('chat.forwarded')}</Txt>
            </View>
          ) : null}
          {message.replyTo ? <Quote reply={message.replyTo} mine={mine} /> : null}
          {picture ? (
            <View style={{ borderRadius: 16, overflow: 'hidden', alignSelf: 'flex-start' }}>
              <MediaBody album={album} width={(width ?? 300) - 8} />
              {text ? null : <View style={styles.photoMeta} pointerEvents="none">{meta('photo')}</View>}
            </View>
          ) : null}
          {message.media?.kind === 'file' ? <FileBody message={message} mine={mine} /> : null}
          {message.voice ? <VoiceBody message={message} mine={mine} /> : null}
          {message.poll ? <PollBody message={message} mine={mine} /> : null}
          {text ? (
            <View style={picture ? { paddingHorizontal: 8, paddingTop: 6, paddingBottom: 3, width: 0, minWidth: '100%' } : null}>
              <TextBody text={text} mentions={message.mentions} mine={mine} tail={message.linkPreview ? 0 : tailLength} />
            </View>
          ) : null}
          {message.linkPreview ? <LinkCard preview={message.linkPreview} mine={mine} /> : null}
          {picture && !text ? null : (
            <View style={text && !message.linkPreview ? [styles.floating, picture ? { right: 12, bottom: 8 } : null] : styles.below}>{meta(side)}</View>
          )}
        </>
      )}
    </MenuArea>
  );
}

const styles = StyleSheet.create({
  bubble: { borderRadius: 20, paddingHorizontal: 12, paddingTop: 7, paddingBottom: 7, minWidth: 64 },
  photoMeta: { position: 'absolute', right: 7, bottom: 7 },
  floating: { position: 'absolute', right: 11, bottom: 7 },
  below: { alignSelf: 'flex-end', marginTop: 3 },
  plainMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, marginTop: 3 },
});
