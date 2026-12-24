import React, { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { MessageHitV2 } from '@pigeon/shared';
import { PipPoster } from '../../src/components/PipPoster';
import { messages } from '../../src/data';
import { HitRow } from '../../src/home/HitRow';
import { hitKey } from '../../src/home/logic';
import { useAction } from '../../src/home/useAction';
import { useErrorText, useI18n } from '../../src/i18n';
import { EmptyState, Header, IconButton, Screen, SkeletonRows } from '../../src/ui';

export default function BookmarksScreen() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { run } = useAction();
  const [items, setItems] = useState<MessageHitV2[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setError(null);
    messages.bookmarks().then((answer) => setItems(answer.items as MessageHitV2[]), setError);
  }, []);
  useFocusEffect(load);
  const remove = (hit: MessageHitV2) => run('remove', async () => {
    await messages.bookmark({ ...hit.message, bookmarked: true });
    setItems((now) => now?.filter((item) => hitKey(item) !== hitKey(hit)) ?? null);
  }, t('home.saved.removed'));
  return (
    <Screen>
      <Header title={t('profile.bookmarks')} />
      <FlatList
        data={items ?? []}
        keyExtractor={hitKey}
        contentContainerStyle={{ padding: 6, paddingBottom: 24, flexGrow: 1 }}
        renderItem={({ item }) => (
          // Two buttons side by side, not one inside the other.
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <HitRow hit={item} onPress={() => router.push(`/chat/${item.chatId}?msg=${item.message.id}` as never)} />
            </View>
            <IconButton icon="bookmark" label={t('home.saved.remove')} iconSize={20} onPress={() => void remove(item)} />
          </View>
        )}
        ListEmptyComponent={error ? <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: load }} />
          : items ? <EmptyState art={<PipPoster pose="read" size={140} />} title={t('home.saved.title')} body={t('profile.bookmarksEmpty')} />
            : <SkeletonRows />}
      />
    </Screen>
  );
}
