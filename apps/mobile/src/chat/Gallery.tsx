import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { MediaKind, MessageV2 } from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import { chats, displayName } from '../data';
import { formatDay, formatDuration } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { useTheme } from '../theme';
import { BottomInset, EmptyState, Header, ListRow, Press, Screen, Segmented, SkeletonRows, Txt, useToast } from '../ui';
import { imageSource } from './MediaBody';
import { formatBytes } from './rows';
import { saveMedia } from './save-file';
import { Viewer } from './Viewer';

/** Newest first, one page at a time. */
export function useGallery(chatId: number, kind: MediaKind | 'postcard') {
  const [state, setState] = useState<{ items: MessageV2[]; hasMore: boolean; error: unknown; ready: boolean }>({ items: [], hasMore: false, error: null, ready: false });
  const busy = useRef(false);
  const load = useCallback(async (before?: number) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { messages, hasMore } = await chats.gallery(chatId, kind, before);
      const page = [...messages].sort((a, b) => b.id - a.id);
      setState((s) => ({ items: before ? [...s.items, ...page] : page, hasMore, error: null, ready: true }));
    } catch (error) {
      setState((s) => ({ ...s, error, ready: true }));
    } finally {
      busy.current = false;
    }
  }, [chatId, kind]);
  useEffect(() => void load(), [load]);
  const more = () => {
    if (state.hasMore) void load(state.items.at(-1)?.id);
  };
  return { ...state, more, retry: () => void load() };
}

export function Gallery({ chatId }: { chatId: number }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<MediaKind>('image');
  return (
    <Screen maxWidth={900}>
      <Header title={t('chat.media')} />
      <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
        <Segmented
          label={t('chat.media')} value={kind} onChange={setKind}
          options={[{ value: 'image', label: t('chat.media.photos') }, { value: 'video', label: t('chat.media.videos') }, { value: 'file', label: t('chat.media.files') }]}
        />
      </View>
      <Page key={kind} chatId={chatId} kind={kind} />
    </Screen>
  );
}

function Page({ chatId, kind }: { chatId: number; kind: MediaKind }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { items, error, ready, more, retry } = useGallery(chatId, kind);
  const [viewing, setViewing] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  if (!ready) return <View style={{ padding: 8 }}><SkeletonRows count={5} /></View>;
  if (error && items.length === 0) return <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: retry }} />;
  if (items.length === 0) return <EmptyState art={<PipPoster pose="peck" size={130} />} title={t(`chat.media.empty.${kind}`)} />;
  const columns = kind === 'file' ? 1 : Math.max(3, Math.floor(width / 150));
  const size = (width - 3 * (columns - 1)) / columns;
  return (
    // The key matters: on the web a View that takes the skeleton's place would never report its size.
    <View key="grid" style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <FlatList
          key={columns} data={items} numColumns={columns} keyExtractor={(m) => String(m.id)} onEndReached={more} onEndReachedThreshold={1}
          columnWrapperStyle={columns > 1 ? { gap: 3, marginBottom: 3 } : undefined} ListFooterComponent={<BottomInset min={16} />}
          renderItem={({ item }) => {
            if (!item.media) return null;
            const { media } = item;
            if (kind === 'file') {
              return (
                <ListRow
                  icon="document-text-outline" title={media.fileName || t('chat.preview.file')}
                  subtitle={[formatBytes(media.sizeBytes, locale), item.author ? displayName(item.author) : '', formatDay(item.createdAt, locale)].filter(Boolean).join(' · ')}
                  onPress={() => void saveMedia(media).catch((err: unknown) => showToast(errorText(err), { tone: 'error' }))}
                />
              );
            }
            return (
              <Press onPress={() => setViewing(item.id)} accessibilityRole="imagebutton" accessibilityLabel={item.content || `${t(kind === 'video' ? 'chat.preview.video' : 'chat.preview.photo')}, ${formatDay(item.createdAt, locale)}`} style={{ width: size, height: size, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }} testID="gallery-item">
                {media.thumbUrl || kind === 'image' ? (
                  <Image source={imageSource(media.thumbUrl ?? media.url, Boolean(media.thumbUrl))} style={{ width: size, height: size }} contentFit="cover" transition={120} />
                ) : <Ionicons name="videocam" size={28} color={colors.faint} />}
                {kind === 'video' ? (
                  <View style={{ position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: 'rgba(8,18,26,0.66)' }}>
                    <Ionicons name="play" size={11} color="#FFFFFF" /><Txt variant="caption" style={{ color: '#FFFFFF' }}>{formatDuration(media.durationMs)}</Txt>
                  </View>
                ) : null}
              </Press>
            );
          }}
        />
      ) : null}
      <Viewer items={[...items].reverse()} startId={viewing} onClose={() => setViewing(null)} onNeedMore={more} />
    </View>
  );
}
