// The frame around a game: tutorial, countdown, pause, results.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  GAME_LINES, pickLine, pigeonVoiceLine, type GameId, type LeaderboardEntry, type PigeonLifeStage, type PigeonPersonality, type PigeonStyle,
} from '@pigeon/shared';
import { Pip } from '../components/Pip';
import { displayName } from '../data';
import { useI18n } from '../i18n';
import { useAppVisible } from '../lifecycle';
import { fonts, makeStyles } from '../theme';
import { Button, haptic, onHardwareBack, Press, Txt, useBackCloses } from '../ui';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import { FallingArt, Feather } from './art';
import { Board } from './Board';
import { CrumbsGame } from './CrumbsGame';
import { useKeys, type GameResult } from './field';
import { RaceGame } from './RaceGame';
import { nextRival } from './scoring';
import type { SubmitState } from './useSubmit';

type Phase = 'intro' | 'countdown' | 'play' | 'ending' | 'over';

export type PlayProps = {
  game: GameId; width: number; height: number; topInset: number; bottomInset: number;
  style: PigeonStyle; stage: PigeonLifeStage; scenery: string; night: boolean; name: string; personality: string;
  board: readonly LeaderboardEntry[]; myId: number | undefined;
  submit: { state: SubmitState; send: (game: GameId, score: number) => Promise<void>; retry: () => void };
  /** It has just left with a postcard: this match may end, another one may not start. */
  away: boolean;
  onExit: () => void;
  onChallenge: (score: number) => void;
};

export function Play({
  game, width, height, topInset, bottomInset, style, stage, scenery, night, name, personality, board, myId, submit, away, onExit, onChallenge,
}: PlayProps) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('intro');
  const [paused, setPaused] = useState(false);
  const [round, setRound] = useState(1);
  const [result, setResult] = useState<GameResult & { record: boolean } | null>(null);
  const visible = useAppVisible();
  const seed = useMemo(() => Math.floor(Math.random() * 2 ** 31) + round, [round]);
  // Who there is to beat is decided at the start: my own new score must not move the line.
  const start = useRef(board);
  const rivals = useMemo(() => start.current.filter((entry) => entry.user.id !== myId), [round, myId]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = phase === 'countdown' || phase === 'play';
  useEffect(() => {
    if (!visible && busy) setPaused(true);
  }, [visible, busy]);

  const { send } = submit;
  const onOver = useCallback((outcome: GameResult) => {
    const before = start.current.find((entry) => entry.user.id === myId)?.score ?? 0;
    setResult({ ...outcome, record: outcome.score > before });
    setPhase('ending');
    void send(game, outcome.score);
  }, [game, myId, send]);
  useEffect(() => {
    if (phase !== 'ending') return undefined;
    // A breath to see what happened, then the results.
    const timer = setTimeout(() => setPhase('over'), 900);
    return () => clearTimeout(timer);
  }, [phase]);

  const waiting = away && phase === 'intro';
  useEffect(() => {
    if (waiting) onExit();
  }, [waiting, onExit]);

  const again = () => {
    if (away) {
      onExit();
      return;
    }
    start.current = board;
    setRound((n) => n + 1);
    setResult(null);
    setPaused(false);
    setPhase('countdown');
  };
  const resume = () => {
    setPaused(false);
    setPhase('countdown');
  };
  const leave = useCallback(() => {
    if (busy && !paused) setPaused(true);
    else onExit();
  }, [busy, paused, onExit]);
  // Browser Back: the first one pauses, the second one leaves the match.
  const focused = useIsFocused(); // a game under a chat opened from a banner must not take its Back
  useBackCloses(focused, leave);
  useEffect(() => {
    if (Platform.OS === 'web' || !focused) return undefined;
    return onHardwareBack(leave);
  }, [leave, focused]);
  useKeys(focused, (key, down) => {
    if (!down) return false;
    if (key === 'Escape') {
      leave();
      return true;
    }
    if (key === 'p' && busy) {
      setPaused(true);
      return true;
    }
    return false;
  });

  // A browser bar that slides away in the middle of a game must not start it again.
  const size = useRef({ width, height });
  if (!busy && phase !== 'ending') size.current = { width, height };
  const Field = game === 'crumbs' ? CrumbsGame : RaceGame;
  return (
    <View style={{ width, height, overflow: 'hidden' }} testID={`game-${phase}${paused ? '-paused' : ''}`}>
      <Field
        key={`${round}:${size.current.width}x${size.current.height}`} seed={seed} {...size.current} topInset={topInset} running={phase === 'play' && !paused} style={style} stage={stage}
        scenery={scenery} night={night} rivals={rivals} onOver={onOver} label={t(game === 'crumbs' ? 'games.fieldCrumbs' : 'games.fieldRace')}
      />
      {busy && !paused ? (
        <Press onPress={() => setPaused(true)} accessibilityLabel={t('games.pause')} feedback="tap" effect="scale" style={[styles.pause, { top: topInset }]}>
          <Ionicons name="pause" size={22} color="#2C3550" />
        </Press>
      ) : null}
      {phase === 'countdown' && !paused ? <Countdown key={round} onDone={() => setPhase('play')} word={t('games.go')} /> : null}
      {phase === 'intro' ? <Tutorial game={game} name={name} style={style} onStart={() => setPhase('countdown')} onBack={onExit} /> : null}
      {paused && busy ? (
        <Over>
          <Pip animation="sleep" size={150} style={style} stage={stage} priority={60} />
          <Txt variant="hero" center>{t('games.paused')}</Txt>
          <Txt color="muted" center>{t('games.pausedBody', { name })}</Txt>
          <Button title={t('games.resume')} icon="play" size="lg" fullWidth onPress={resume} />
          <Button title={t('games.quit')} variant="ghost" fullWidth onPress={onExit} />
        </Over>
      ) : null}
      {phase === 'over' && result ? (
        <Results game={game} result={result} board={board} myId={myId} personality={personality} style={style} stage={stage} submit={submit}
          maxHeight={height - topInset - bottomInset - 24} onAgain={again} onExit={onExit} onChallenge={() => onChallenge(result.score)} />
      ) : null}
    </View>
  );
}

/** A card in the middle, over a dimmed game. */
function Over({ children, maxHeight }: { children: React.ReactNode; maxHeight?: number }) {
  const cards = useStyles();
  const rise = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) rise.setValue(1);
    else Animated.spring(rise, { toValue: 1, friction: 7, tension: 90, useNativeDriver: NATIVE_DRIVER }).start();
  }, [rise, reduced]);
  return (
    <View style={styles.dim}>
      <Animated.ScrollView
        style={[cards.card, { maxHeight, opacity: rise.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}
        contentContainerStyle={cards.inside}
      >
        {children}
      </Animated.ScrollView>
    </View>
  );
}

function Tutorial({ game, name, style, onStart, onBack }: { game: GameId; name: string; style: PigeonStyle; onStart: () => void; onBack: () => void }) {
  const { t } = useI18n();
  const cards = useStyles();
  const mouse = Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;
  const rows: Array<[React.ReactNode, string]> = game === 'crumbs' ? [
    [<Ionicons key="i" name={mouse ? 'swap-horizontal' : 'hand-left-outline'} size={27} color="#3B4A6B" />, mouse ? t('games.crumbs.how1Keys') : t('games.crumbs.how1', { name })],
    [<FallingArt key="i" kind="croissant" size={36} />, t('games.crumbs.how2')],
    [<FallingArt key="i" kind="sock" size={36} />, t('games.crumbs.how3')],
  ] : [
    [<Ionicons key="i" name="arrow-up-circle-outline" size={30} color="#3B4A6B" />, mouse ? t('games.race.how1Keys') : t('games.race.how1')],
    [<Ionicons key="i" name="home-outline" size={26} color="#3B4A6B" />, t('games.race.how2')],
    [<Feather key="i" on size={32} />, t('games.race.how3')],
  ];
  useKeys(useIsFocused(), (key, down) => {
    if (down && (key === 'Enter' || key === ' ')) {
      onStart();
      return true;
    }
    return false;
  });
  return (
    <Over>
      <Pip animation={game === 'crumbs' ? 'walk' : 'fly'} size={130} style={style} priority={60} />
      <Txt variant="hero" center>{t(`games.${game}.title`)}</Txt>
      <View style={{ alignSelf: 'stretch', gap: 8 }}>
        {rows.map(([picture, text]) => (
          <View key={text} style={cards.how}><View style={cards.howPicture}>{picture}</View><Txt style={{ flex: 1 }}>{text}</Txt></View>
        ))}
      </View>
      <Button title={t('games.start')} size="lg" fullWidth onPress={onStart} />
      <Button title={t('games.back')} variant="ghost" fullWidth onPress={onBack} />
    </Over>
  );
}

function Countdown({ onDone, word }: { onDone: () => void; word: string }) {
  const [left, setLeft] = useState(3);
  const pop = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    haptic(left > 0 ? 'select' : 'success');
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 140, useNativeDriver: NATIVE_DRIVER }).start();
    const timer = setTimeout(() => (left > 0 ? setLeft(left - 1) : done.current()), left > 0 ? 620 : 380);
    return () => clearTimeout(timer);
  }, [left, pop]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]} accessibilityLiveRegion="assertive">
      <Animated.View style={[styles.count, { transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [1.7, 1] }) }] }]}>
        <Animated.Text allowFontScaling={false} style={styles.countText}>{left > 0 ? left : word}</Animated.Text>
      </Animated.View>
    </View>
  );
}

function Results({ game, result, board, myId, personality, style, stage, submit, maxHeight, onAgain, onExit, onChallenge }: {
  game: GameId; result: GameResult & { record: boolean }; personality: string; maxHeight: number;
  onAgain: () => void; onExit: () => void; onChallenge: () => void;
} & Pick<PlayProps, 'board' | 'myId' | 'style' | 'stage' | 'submit'>) {
  const { t, locale } = useI18n();
  const cards = useStyles();
  const quip = pickLine([GAME_LINES[personality as PigeonPersonality] ?? GAME_LINES.chaotic]);
  const rival = nextRival(board, myId, result.score);
  const { score, record } = result;
  const title = game === 'race' && result.finished ? t('games.over.finish')
    : record && score > 0 ? t('games.over.record') : t(score > (game === 'crumbs' ? 60 : 300) ? 'games.over.1' : 'games.over.0');
  useEffect(() => haptic(record && score > 0 ? 'success' : 'tap'), [record, score]);
  return (
    <Over maxHeight={maxHeight}>
      <Pip animation={record && score > 0 ? 'dance' : 'hop'} size={136} style={style} stage={stage} priority={60} />
      <Txt variant="title" center>{title}</Txt>
      <Txt style={cards.big} color="primaryDeep" maxFontSizeMultiplier={1.2} testID="game-result">{score}</Txt>
      <Txt color="muted" center style={{ fontStyle: 'italic' }}>{pigeonVoiceLine(quip, locale)}</Txt>
      {rival ? <Txt variant="label" color="pinkDeep" center>{t('games.rival', { points: t('games.points', { count: rival.score - score }), who: displayName(rival.user) })}</Txt> : null}
      <View style={cards.boardBox}>
        <Board entries={board} myId={myId} title={t('games.board')} />
        {submit.state === 'failed' ? (
          <Press onPress={submit.retry} accessibilityLabel={`${t('games.notSaved')} ${t('common.retry')}`} style={cards.failed}>
            <Txt variant="label" color="red">{t('games.notSaved')}</Txt><Txt variant="label" color="primary">{t('common.retry')}</Txt>
          </Press>
        ) : submit.state === 'none' ? null : (
          <Txt variant="caption" center testID={`score-${submit.state}`}>{t(submit.state === 'saved' ? 'games.saved' : 'games.saving')}</Txt>
        )}
      </View>
      <Button title={t('games.again')} icon="refresh" size="lg" fullWidth onPress={onAgain} />
      {score > 0 ? <Button title={t('games.challenge')} icon="chatbubble-ellipses" variant="pink" fullWidth onPress={onChallenge} /> : null}
      <Button title={t('games.back')} variant="ghost" fullWidth onPress={onExit} />
    </Over>
  );
}

const styles = StyleSheet.create({
  pause: { position: 'absolute', left: 14, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.92)' },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(22, 26, 52, 0.52)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  count: { minWidth: 132, height: 132, borderRadius: 66, paddingHorizontal: 26, backgroundColor: '#FFC9D6', borderWidth: 5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: fonts.displayBold, fontSize: 62, lineHeight: 74, color: '#5A1F33' },
});

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  card: { width: '100%', maxWidth: 390, flexGrow: 0, borderRadius: radius.xl, backgroundColor: colors.surface, ...shadow.lg },
  inside: { padding: 20, gap: 10, alignItems: 'center' },
  how: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface2, borderRadius: radius.md, padding: 8, paddingRight: 14 },
  howPicture: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#E3F2FB', alignItems: 'center', justifyContent: 'center' },
  big: { fontFamily: fonts.displayBold, fontSize: 60, lineHeight: 66, fontVariant: ['tabular-nums'] },
  boardBox: { alignSelf: 'stretch', backgroundColor: colors.surface2, borderRadius: radius.lg, padding: 12, gap: 4 },
  failed: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' },
}));
