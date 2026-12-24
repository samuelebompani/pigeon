import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { MediaAttachment } from '@pigeon/shared';
import { mediaUrl, messages as letters, useUploadProgress, type ChatMessage } from '../data';
import { formatDuration } from '../format';
import { useI18n } from '../i18n';
import { fonts, useTheme } from '../theme';
import { IconButton, Press, ProgressRing, Txt } from '../ui';
import { useRoom, type Anchor } from './room';
import { albumLayout, formatBytes, photoSize } from './rows';

/** Signed addresses change at every load; the part before "?" (and which size it is) names the picture. */
export function imageSource(url: string | null | undefined, thumb = false) {
  const uri = mediaUrl(url);
  return uri ? { uri, cacheKey: `${uri.split('?')[0]}${thumb ? '#thumb' : ''}` } : null;
}

const isGif = (media: MediaAttachment) => media.mime === 'image/gif';

/** One picture or video still, with its upload ring or play button. */
export function PhotoTile({ message, width, height, radius = 0, onPress, onMenu }: {
  message: ChatMessage; width: number; height: number; radius?: number;
  onPress: () => void; onMenu?: (anchor: Anchor) => void;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const media = message.media as MediaAttachment;
  // Moving pictures and large bubbles use the original; thumbnails do for the small tiles.
  const [broken, setBroken] = useState(false);
  const still = media.thumbUrl && !isGif(media) && !broken ? imageSource(media.thumbUrl, true)
    : media.kind === 'image' ? imageSource(media.url) : null;
  const label = message.content || t(media.kind === 'video' ? 'chat.preview.video' : 'chat.preview.photo');
  return (
    <Press
      onPress={onPress}
      onLongPress={onMenu ? () => onMenu(null) : undefined}
      delayLongPress={280}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      testID="photo"
      style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surface3 }}
    >
      {still ? (
        <Image
          source={still}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          recyclingKey={message.key}
          transition={message.pending ? 0 : 140}
          onError={() => setBroken(true)}
        />
      ) : <View style={styles.middle}><Ionicons name={media.kind === 'video' ? 'videocam' : 'image'} size={30} color={colors.faint} /></View>}
      {media.kind === 'video' ? (
        <>
          {message.pending ? null : (
            <View style={styles.middle}><View style={styles.play}><Ionicons name="play" size={24} color="#FFFFFF" style={{ marginLeft: 3 }} /></View></View>
          )}
          <View style={styles.length}>
            <Ionicons name="videocam" size={11} color="#FFFFFF" />
            {media.durationMs > 0 ? <Text style={styles.lengthText}>{formatDuration(media.durationMs)}</Text> : null}
          </View>
        </>
      ) : null}
      {message.pending ? <View style={styles.middle}><UploadRing message={message} /></View> : null}
    </Press>
  );
}

/** Progress of a file on its way. The cross stops it. */
export function UploadRing({ message, size = 48 }: { message: ChatMessage; size?: number }) {
  const { t } = useI18n();
  const progress = useUploadProgress(message);
  if (message.pending?.state === 'failed') {
    return <View style={[styles.play, { width: size, height: size, borderRadius: size / 2 }]}><Ionicons name="alert" size={24} color="#FFFFFF" /></View>;
  }
  return (
    <View style={[styles.play, { width: size, height: size, borderRadius: size / 2 }]}>
      {progress === null ? <ActivityIndicator color="#FFFFFF" /> : (
        <ProgressRing value={progress} size={size - 4} stroke={3} color="pink" label={t('chat.uploading')}>
          <IconButton
            icon="close" label={t('chat.uploadStop')} size={size - 12} iconSize={18}
            onPress={() => void letters.discard(message.clientId ?? '')}
            style={{ backgroundColor: 'transparent' }}
          />
        </ProgressRing>
      )}
    </View>
  );
}

/** A photo or video, or an album of them. */
export function MediaBody({ album, width }: { album: ChatMessage[]; width: number }) {
  const { actions } = useRoom();
  if (album.length === 1) {
    const [message] = album;
    const size = photoSize(message.media as MediaAttachment, width);
    return <PhotoTile message={message} {...size} onPress={() => actions.openMedia(message)} onMenu={(at) => actions.openMenu(message, at)} />;
  }
  const { tiles, height } = albumLayout(album.length, width);
  return (
    <View style={{ width, height }}>
      {album.map((message, i) => {
        const tile = tiles[i];
        if (!tile) return null;
        return (
          <View
            key={message.key}
            style={{ position: 'absolute', left: tile.x, top: tile.y }}
            {...({ onContextMenu: (e: MenuEvent) => {
              e.preventDefault();
              e.stopPropagation?.();
              actions.openMenu(message, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
            } } as object)}
          >
            <PhotoTile
              message={message} width={tile.width} height={tile.height}
              onPress={() => actions.openMedia(message)} onMenu={(at) => actions.openMenu(message, at)}
            />
            {message.reactions.length > 0 ? (
              <View style={styles.tileReaction} pointerEvents="none"><Text style={{ fontSize: 12 }}>{message.reactions.map((r) => r.emoji).join('')}</Text></View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export type MenuEvent = { preventDefault: () => void; stopPropagation?: () => void; nativeEvent: { pageX: number; pageY: number } };

/** A document: name, size and a way to open it. */
export function FileBody({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const { colors } = useTheme();
  const { t, locale } = useI18n();
  const { actions } = useRoom();
  const media = message.media as MediaAttachment;
  const name = media.fileName || t('chat.preview.file');
  const extension = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
  return (
    <Press
      onPress={() => actions.openMedia(message)}
      onLongPress={() => actions.openMenu(message, null)}
      delayLongPress={280}
      disabled={Boolean(message.pending)}
      accessibilityLabel={t('chat.openFile', { name })}
      style={styles.file}
    >
      {message.pending ? <UploadRing message={message} size={44} /> : (
        <View style={[styles.fileIcon, { backgroundColor: mine ? 'rgba(255,255,255,0.18)' : colors.primarySoft }]}>
          <Ionicons name="document-text-outline" size={22} color={mine ? colors.onBubbleMine : colors.primaryDeep} />
        </View>
      )}
      <View style={{ flexShrink: 1, minWidth: 90 }}>
        <Txt variant="label" numberOfLines={2} style={{ color: mine ? colors.onBubbleMine : colors.onBubbleTheirs }}>{name}</Txt>
        <Txt variant="caption" style={{ color: mine ? colors.onBubbleMineMuted : colors.muted }}>
          {[extension, media.sizeBytes ? formatBytes(media.sizeBytes, locale) : null].filter(Boolean).join(' · ')}
        </Txt>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,20,32,0.55)' },
  length: {
    position: 'absolute', left: 8, top: 8, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 9,
    paddingHorizontal: 6, paddingVertical: 2, backgroundColor: 'rgba(8,20,32,0.55)',
  },
  lengthText: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 11 },
  tileReaction: { position: 'absolute', right: 5, top: 5, borderRadius: 10, paddingHorizontal: 5, paddingVertical: 1, backgroundColor: 'rgba(255,255,255,0.92)' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, minWidth: 180 },
  fileIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
