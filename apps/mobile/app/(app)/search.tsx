import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { MessageHitV2 } from '@pigeon/shared';
import { EmptyArt, PipPoster } from '../../src/art';
import { chats, chatTitle, useHome } from '../../src/data';
import { HitRow } from '../../src/home/HitRow';
import { hitKey, matchChats, parseLookup } from '../../src/home/logic';
import { useErrorText, useI18n } from '../../src/i18n';
import { goBack, openChat } from '../../src/navigation';
import { ChatAvatar, EmptyState, IconButton, KeyboardArea, ListRow, Screen, SearchField, SkeletonRows, Txt } from '../../src/ui';

type State = { hits: MessageHitV2[]; busy: boolean; error: unknown };

/** Everything in one box: chats, people by username, and the text of every message. */
export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { q } = useLocalSearchParams<{ q?: string }>();
  const { conversations } = useHome();
  const [text, setText] = useState(q ?? '');
  const [state, setState] = useState<State>({ hits: [], busy: false, error: null });
  const [attempt, setAttempt] = useState(0);
  const query = text.trim();
  // The wide list keeps this screen open and sends a new question.
  useEffect(() => {
    if (q) setText(q);
  }, [q]);
  useEffect(() => {
    if (query.length < 2) {
      setState({ hits: [], busy: false, error: null });
      return;
    }
    const abort = new AbortController();
    setState((now) => ({ ...now, busy: true, error: null }));
    const timer = setTimeout(() => {
      chats.searchAll(query, abort.signal).then(
        ({ results }) => !abort.signal.aborted && setState({ hits: results, busy: false, error: null }),
        (error: unknown) => !abort.signal.aborted && setState({ hits: [], busy: false, error }),
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, attempt]);

  const found = useMemo(() => matchChats(conversations, query).slice(0, 8), [conversations, query]);
  const lookup = parseLookup(query);
  const person = lookup?.kind === 'person' && !found.some((c) => c.partner?.username.toLowerCase() === lookup.username.toLowerCase()) ? lookup.username : null;
  const title = (label: string) => <Txt variant="label" color="muted" accessibilityRole="header" style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 }}>{label}</Txt>;
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, gap: 4 }}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => goBack(router)} />
        <View style={{ flex: 1 }}><SearchField value={text} onChangeText={setText} autoFocus placeholder={t('search.placeholder')} testID="search-all" /></View>
      </View>
      <KeyboardArea offset={insets.top + 60}>
        <FlatList
          data={query.length < 2 ? [] : state.hits}
          keyExtractor={hitKey}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 24 }}
          renderItem={({ item }) => <HitRow hit={item} query={query} onPress={() => router.push(`/chat/${item.chatId}?msg=${item.message.id}` as never)} />}
          ListHeaderComponent={query ? (
            <View>
              {found.length || person ? title(t('search.chats')) : null}
              {found.map((chat) => (
                <ListRow key={chat.chatId} left={<ChatAvatar chat={chat} size={44} />} title={chatTitle(chat)} subtitle={chat.partner ? `@${chat.partner.username}` : t('groups.members', { count: chat.group.memberCount })} onPress={() => openChat(router, chat.chatId)} />
              ))}
              {person ? <ListRow icon="person-add" title={t('home.find.person', { username: person })} subtitle={t('home.find.exact')} chevron onPress={() => router.push(`/new-chat?u=${person}` as never)} /> : null}
              {state.hits.length ? title(t('search.messages')) : null}
            </View>
          ) : undefined}
          ListEmptyComponent={query.length < 2 ? (
            <EmptyState art={<PipPoster pose="peck" size={130} />} title={t('search.title')} body={t('search.hint')} />
          ) : state.busy ? <SkeletonRows count={5} />
            : state.error ? <EmptyState title={errorText(state.error)} action={{ title: t('common.retry'), onPress: () => setAttempt((n) => n + 1) }} />
              : <EmptyState art={<EmptyArt kind="results" size={190} />} title={t('search.empty')} body={t('search.emptyBody')} />}
        />
      </KeyboardArea>
    </Screen>
  );
}
