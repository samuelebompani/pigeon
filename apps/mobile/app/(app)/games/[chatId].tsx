import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GameId } from '@pigeon/shared';
import { messages, useChat, useNest, useSettings } from '../../../src/data';
import { Board } from '../../../src/games/Board';
import { GamePoster } from '../../../src/games/GameArt';
import { Play } from '../../../src/games/Play';
import { useSubmit } from '../../../src/games/useSubmit';
import { useErrorText, useI18n } from '../../../src/i18n';
import { goBack, returnToChat, toChatList } from '../../../src/navigation';
import { AwayNotice, EmptyNest } from '../../../src/nest/Adopt';
import { useDayPart } from '../../../src/nest/NestScene';
import { useAway } from '../../../src/nest/useAway';
import { Button, EmptyState, Header, makeStyles, Press, Screen, Skeleton, Txt } from '../../../src/ui';

const GAMES: readonly GameId[] = ['crumbs', 'race'];

export default function GamesScreen() {
  const params = useLocalSearchParams<{ chatId: string; game?: string }>();
  const chatId = Number(params.chatId);
  const router = useRouter();
  const { t } = useI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { me } = useSettings();
  const { gone } = useChat(chatId);
  const { nest, loading, error, refresh } = useNest(chatId);
  const away = useAway(nest, refresh);
  const submit = useSubmit(chatId);
  const part = useDayPart();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [game, setGame] = useState<GameId | null>(() => GAMES.find((id) => id === params.game) ?? null);

  useEffect(() => {
    if (gone) toChatList(router);
  }, [gone, router]);

  const pigeon = nest?.pigeon?.status === 'active' ? nest.pigeon : null;
  const progress = nest?.progress ?? null;
  const name = pigeon?.name ?? t('avatar.pigeon');
  const night = part === 'night';
  const { width, height } = box;

  let body: React.ReactNode;
  if (!nest) {
    body = error && !loading
      ? <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: () => void refresh() }} />
      : <View style={styles.list}><Skeleton height={230} radius={22} /><Skeleton height={230} radius={22} /></View>;
  } else if (!pigeon) {
    body = (
      <EmptyState art={<EmptyNest />} title={t('games.noPigeonTitle')} body={t('games.noPigeonBody')}
        action={{ title: t('postcard.noPigeonCta'), onPress: () => router.push(`/nest/${chatId}` as never) }} />
    );
  } else if (away) {
    body = <AwayNotice name={name} back={away.back} action={{ title: t('pigeon.backToChat'), onPress: () => returnToChat(router, chatId) }} />;
  } else if (width > 0) {
    const wide = width >= 700;
    const card = wide ? (Math.min(width, 980) - 46) / 2 : width - 32;
    body = (
      <ScrollView contentContainerStyle={[styles.list, wide ? styles.wide : null, { paddingBottom: insets.bottom + 24 }]}>
        {GAMES.map((id) => {
          const board = progress?.leaderboard[id] ?? [];
          return (
            <View key={id} style={[styles.card, { width: card }]}>
              <Press onPress={() => setGame(id)} effect="scale" accessibilityLabel={`${t('games.play')}: ${t(`games.${id}.title`)}`} testID={`play-${id}`}>
                <GamePoster game={id} width={card - 2} height={Math.min(210, card * 0.52)} style={pigeon.style} stage={pigeon.stage} night={night} />
              </Press>
              <View style={styles.inside}>
                <View style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt variant="title">{t(`games.${id}.title`)}</Txt>
                    <Txt variant="small">{t(`games.${id}.tagline`)}</Txt>
                  </View>
                  <Button title={t('games.play')} icon="play" onPress={() => setGame(id)} accessibilityLabel={`${t('games.play')}: ${t(`games.${id}.title`)}`} />
                </View>
                <Board entries={board} myId={me?.id} title={t('games.board')} />
              </View>
            </View>
          );
        })}
        <Txt variant="caption" center style={{ width: '100%' }}>{t('games.boardReset')}</Txt>
      </ScrollView>
    );
  }

  // A match that has begun may end, whatever the others send meanwhile.
  const begun = useRef(false);
  const playing = game !== null && pigeon !== null && width > 0 && (!away || begun.current);
  begun.current = playing;
  return (
    <Screen edges={playing ? ['left', 'right'] : ['top', 'left', 'right']} maxWidth={980}>
      {/* Dragging from the edge steers the pigeon, it must not leave the game. */}
      <Stack.Screen options={{ gestureEnabled: !playing }} />
      {playing ? null : <Header title={t('games.title')} subtitle={pigeon ? t('games.subtitle', { name }) : undefined} onBack={() => goBack(router, `/chat/${chatId}`)} />}
      <View style={{ flex: 1 }} onLayout={(event) => {
        const { width: w, height: h } = event.nativeEvent.layout;
        setBox((now) => (now.width === Math.round(w) && now.height === Math.round(h) ? now : { width: Math.round(w), height: Math.round(h) }));
      }}>
        {playing ? (
          <Play
            key={game} game={game} width={width} height={height} topInset={insets.top + 12} bottomInset={insets.bottom} style={pigeon.style} stage={pigeon.stage}
            scenery={progress?.scenery ?? 'rooftop'} night={night} name={name} personality={pigeon.personality ?? 'chaotic'}
            board={progress?.leaderboard[game] ?? []} myId={me?.id} submit={submit} away={away !== null} onExit={() => setGame(null)}
            onChallenge={(score) => {
              void messages.send(chatId, { content: t(`games.challengeText.${game}`, { points: t('games.points', { count: score }), name }) });
              setGame(null);
              returnToChat(router, chatId);
            }}
          />
        ) : body}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  list: { padding: 16, gap: 14 },
  wide: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadow.sm },
  inside: { padding: 14, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
}));
