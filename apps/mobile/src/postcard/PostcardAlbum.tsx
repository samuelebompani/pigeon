import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useGallery } from '../chat/Gallery';
import { isFaceDown } from '../chat/PostcardBody';
import { PipPoster } from '../components/PipPoster';
import { displayName, useChat, useSettings } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { returnToChat } from '../navigation';
import { BottomInset, EmptyState, Header, Press, Screen, SkeletonRows } from '../ui';
import { PostcardFace } from './PostcardFace';

/** Every postcard that has landed in a chat, newest first. A tap goes to where it is in the conversation. */
export function PostcardAlbum({ chatId }: { chatId: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const { me } = useSettings();
  const { info } = useChat(chatId);
  const { items, error, ready, more, retry } = useGallery(chatId, 'postcard');
  const [width, setWidth] = useState(0);
  const columns = width >= 620 ? 2 : 1;
  const size = Math.min(420, Math.floor((width - 32 - 16 * (columns - 1)) / columns));
  const pigeon = info?.pigeon?.status === 'active' ? info.pigeon.style : null;
  return (
    <Screen maxWidth={900}>
      <Header title={t('postcard.album')} />
      <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {!ready ? <View style={{ padding: 8 }}><SkeletonRows count={5} /></View>
          : error && items.length === 0 ? <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: retry }} />
            : items.length === 0 ? <EmptyState art={<PipPoster pose="fly" size={130} style={pigeon} />} title={t('postcard.album.empty')} body={t('postcard.album.hint')} />
              : width > 0 ? (
                <FlatList
                  key={columns} data={items} numColumns={columns} keyExtractor={(m) => String(m.id)} onEndReached={more} onEndReachedThreshold={1}
                  contentContainerStyle={{ padding: 16, gap: 16, alignItems: 'center' }} columnWrapperStyle={columns > 1 ? { gap: 16 } : undefined}
                  ListFooterComponent={<BottomInset min={8} />}
                  renderItem={({ item }) => {
                    if (!item.postcard) return null;
                    const mine = item.userId === me?.id;
                    const hidden = isFaceDown(item, mine);
                    return (
                      <Press
                        onPress={() => returnToChat(router, chatId, item.id)} effect="scale" testID="album-card"
                        accessibilityHint={t('postcard.album.open')}
                      >
                        <PostcardFace
                          design={item.postcard.design} width={size} pigeon={pigeon} date={item.postcard.arrivesAt}
                          content={hidden ? null : item.content} sealed={hidden ? t('postcard.album.closed') : undefined}
                          from={mine ? t('common.you') : item.author ? displayName(item.author) : t('chat.someone')}
                        />
                      </Press>
                    );
                  }}
                />
              ) : null}
      </View>
    </Screen>
  );
}
