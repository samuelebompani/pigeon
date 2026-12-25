import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, ScrollView, View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { POSTCARD_DESIGNS, POSTCARD_FLIGHTS_S, type PostcardDesign } from '@pigeon/shared';
import { PostcardArt } from '../../../src/art';
import { FlyingPip, type FlyingPipHandle } from '../../../src/components/FlyingPip';
import { Pip } from '../../../src/components/Pip';
import { displayName, messages as messageActions, useChat, useMessages, useNest, useOnline, useSettings } from '../../../src/data';
import { formatTime } from '../../../src/format';
import { useErrorText, useI18n } from '../../../src/i18n';
import { goBack, returnToChat, toChatList } from '../../../src/navigation';
import { AwayNotice, EmptyNest } from '../../../src/nest/Adopt';
import { useAway } from '../../../src/nest/useAway';
import { minutesLeft, shortDuration, type FlightSeconds } from '../../../src/postcard/flight';
import { PostcardFace } from '../../../src/postcard/PostcardFace';
import { BottomInset, Button, EmptyState, Field, haptic, Header, KEYBOARD_DISMISS, KeyboardArea, makeStyles, Press, Screen, Skeleton, Txt, useReducedMotion } from '../../../src/ui';
import { NATIVE_DRIVER } from '../../../src/ui/hooks';

/** A postcard is short: it has to fit on the card. */
const MAX_TEXT = 280;
type Stage = 'write' | 'leaving' | 'sent';

/** What was being written, for this session only. */
type Draft = { design: PostcardDesign; text: string; flight: FlightSeconds };
/** Per person too: two accounts of the same chat may share a browser. */
const drafts = new Map<string, Draft>();

export default function PostcardScreen() {
  const chatId = Number(useLocalSearchParams<{ chatId: string }>().chatId);
  const router = useRouter();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const online = useOnline();
  const reduced = useReducedMotion();
  const { me } = useSettings();
  const draftKey = `${me?.id}:${chatId}`;
  const { gone } = useChat(chatId);
  const { messages } = useMessages(chatId);
  const { nest, loading, error, refresh } = useNest(chatId);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const away = useAway(nest, refresh);
  const [design, setDesign] = useState<PostcardDesign>(() => drafts.get(draftKey)?.design ?? 'skyline');
  const [text, setText] = useState(() => drafts.get(draftKey)?.text ?? '');
  const [flight, setFlight] = useState<FlightSeconds>(() => drafts.get(draftKey)?.flight ?? 3600);
  const [stage, setStage] = useState<Stage>('write');
  const [sentId, setSentId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const pip = useRef<FlyingPipHandle>(null);
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const leave = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (gone) toChatList(router);
  }, [gone, router]);
  // Leaving the screen does not throw away what was written. After the take-off there is nothing left to keep.
  useEffect(() => {
    if (stage !== 'write') return;
    if (text.trim()) drafts.set(draftKey, { design, text, flight });
    else drafts.delete(draftKey);
  }, [draftKey, design, text, flight, stage]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  const pigeon = nest?.pigeon?.status === 'active' ? nest.pigeon : null;
  const name = pigeon?.name ?? t('avatar.pigeon');
  const mine = useMemo(() => messages.filter((m) => m.postcard && m.author?.id === me?.id), [messages, me?.id]);
  const flying = mine.find((m) => m.postcard && !m.postcard.landed && m.pending?.state !== 'failed') ?? null;
  const refused = sentId ? mine.find((m) => m.pending?.clientId === sentId && m.pending.state === 'failed') ?? null : null;
  // It never left, so the words are still a draft.
  const lost = refused !== null;
  useEffect(() => {
    if (lost) drafts.set(draftKey, { design, text, flight });
  }, [lost, draftKey, design, text, flight]);

  const send = () => {
    const content = text.trim();
    if (!content || stage !== 'write') return;
    Keyboard.dismiss();
    haptic('success');
    // Sent first: the flight is only for show and must never hold the post back.
    drafts.delete(draftKey);
    setSentId(messageActions.send(chatId, { content, postcard: { design, flightSeconds: flight } }));
    if (reduced) {
      setStage('sent');
      return;
    }
    root.current?.measureInWindow((rootX, rootY) => {
      card.current?.measureInWindow((x, y, w, h) => {
        setFrom({ x: x - rootX + w / 2, y: Math.max(90, Math.min(box.height - 120, y - rootY + h / 2)) });
      });
    });
    setStage('leaving');
  };

  // The card folds up, then the pigeon carries it off the top of the screen.
  useEffect(() => {
    if (stage !== 'leaving') return undefined;
    let open = true;
    const finish = () => { if (open) setStage('sent'); };
    Animated.timing(leave, { toValue: 1, duration: 520, easing: Easing.in(Easing.back(1.4)), useNativeDriver: NATIVE_DRIVER }).start();
    // Whatever happens to the animation, the screen moves on.
    const late = setTimeout(finish, 4200);
    return () => {
      open = false;
      clearTimeout(late);
    };
  }, [stage, leave]);
  useEffect(() => {
    if (stage !== 'leaving' || !from) return undefined;
    let open = true;
    const timer = setTimeout(() => {
      const flightOver = pip.current?.deliver(from, { x: box.width + 60, y: 40 }, { carry: 'postcard', duration: 1900, returnHome: false }) ?? Promise.resolve(false);
      void flightOver.then(() => { if (open) setStage('sent'); });
    }, 430);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [stage, from, box.width]);

  const restart = useCallback(() => {
    if (refused?.pending) void messageActions.discard(refused.pending.clientId);
    setSentId(null);
    setFrom(null);
    leave.setValue(0);
    setStage('write');
  }, [refused, leave]);

  const lands = (() => {
    const at = new Date(now + flight * 1000);
    const time = formatTime(at.toISOString());
    return t(at.getDate() === new Date(now).getDate() ? 'postcard.lands' : 'postcard.landsTomorrow', { time });
  })();
  const { width } = box;
  const wide = width >= 760;
  const cardWidth = Math.min(wide ? width * 0.44 : width - 40, 400);
  const face = (
    <PostcardFace design={design} content={text} from={me ? displayName(me) : null} date={now} width={cardWidth} pigeon={pigeon?.style} maxLines={9} sealed={t('postcard.placeholder')} />
  );

  let body: React.ReactNode;
  if (!nest) {
    body = error && !loading
      ? <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: () => void refresh() }} />
      : <View style={styles.page}><Skeleton height={320} radius={18} /><Skeleton height={110} radius={16} /></View>;
  } else if (stage === 'sent') {
    body = refused ? (
      <EmptyState art={<Pip animation="idle" size={150} style={pigeon?.style} stage={pigeon?.stage} />} title={t('postcard.refused')}
        body={t(`error.${refused.pending?.errorCode ?? 'postcard.invalid'}` as 'error.postcard.invalid')} action={{ title: t('common.back'), onPress: restart }} />
    ) : (
      <ScrollView contentContainerStyle={[styles.page, styles.sent]}>
        <View style={{ transform: [{ rotate: '-3deg' }] }}>
          <PostcardFace design={design} content={text} from={me ? displayName(me) : null} date={now} width={Math.min(width - 72, 320)} pigeon={pigeon?.style} maxLines={5} />
        </View>
        <Txt variant="hero" center testID="postcard-sent">{t('postcard.sentTitle', { name })}</Txt>
        <Txt color="muted" center style={{ maxWidth: 380 }}>
          {online ? t('postcard.sentBody', { time: t(`postcard.time.${flight}`) }) : t('postcard.offline', { name })}
        </Txt>
        <Button title={t('postcard.seeChat')} size="lg" onPress={() => returnToChat(router, chatId)} />
      </ScrollView>
    );
  } else if (!pigeon) {
    body = <EmptyState art={<EmptyNest />} title={t('postcard.noPigeonTitle')} body={t('postcard.noPigeonBody')} action={{ title: t('postcard.noPigeonCta'), onPress: () => router.push(`/nest/${chatId}` as never) }} />;
  } else if (away && !flying && stage === 'write') {
    body = <AwayNotice name={name} back={away.back} note={text.trim() ? t('postcard.draftKept') : undefined} action={{ title: t('postcard.seeChat'), onPress: () => returnToChat(router, chatId) }} />;
  } else if (flying?.postcard && stage === 'write') {
    body = (
      <ScrollView contentContainerStyle={[styles.page, styles.sent]}>
        <Pip animation="fly" size={150} style={pigeon.style} stage={pigeon.stage} />
        <Txt variant="hero" center testID="postcard-flying">{t('postcard.flyingTitle')}</Txt>
        <Txt color="muted" center style={{ maxWidth: 380 }}>{t('postcard.flyingBody', { time: shortDuration(minutesLeft(flying.postcard, now) * 60) })}</Txt>
        <PostcardFace design={flying.postcard.design} content={flying.content} from={me ? displayName(me) : null} date={flying.createdAt} width={Math.min(width - 72, 300)} pigeon={pigeon.style} maxLines={4} />
        <Button title={t('postcard.seeChat')} size="lg" onPress={() => returnToChat(router, chatId)} />
      </ScrollView>
    );
  } else {
    const preview = (
      <Animated.View ref={card} collapsable={false} style={{ alignSelf: 'center', opacity: leave.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }), transform: [{ scale: leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0.12] }) }, { rotate: leave.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] }) }] }}>
        {face}
      </Animated.View>
    );
    const form = (
      <View style={{ gap: 18, flex: wide ? 1 : undefined, minWidth: 0 }} pointerEvents={stage === 'write' ? 'auto' : 'none'}>
        <View style={{ gap: 8 }}>
          <Txt variant="label">{t('postcard.pickDesign')}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, padding: 2 }} style={{ marginHorizontal: -2 }}>
            {POSTCARD_DESIGNS.map((id) => (
              <Press key={id} onPress={() => setDesign(id)} effect="scale" feedback="select" accessibilityLabel={t(`postcard.design.${id}`)} accessibilityState={{ selected: design === id }} {...(Platform.OS === 'web' ? { 'aria-pressed': design === id } as object : null)}
                style={[styles.design, design === id ? styles.designOn : null]}>
                <View style={{ borderRadius: 9, overflow: 'hidden' }}><PostcardArt design={id} width={98} height={58} /></View>
                <Txt variant="caption" color={design === id ? 'primaryDeep' : 'muted'} center>{t(`postcard.design.${id}`)}</Txt>
              </Press>
            ))}
          </ScrollView>
        </View>
        <Field label={t('postcard.write')} value={text} onChangeText={setText} placeholder={t('postcard.placeholder')} multiline maxLength={MAX_TEXT} counter />
        <View style={{ gap: 8 }}>
          <Txt variant="label">{t('postcard.flight')}</Txt>
          <View style={styles.flights} accessibilityRole="radiogroup">
            {POSTCARD_FLIGHTS_S.map((seconds) => (
              <Press key={seconds} onPress={() => setFlight(seconds)} effect="scale" feedback="select" accessibilityRole="radio" accessibilityState={{ checked: flight === seconds }} aria-checked={flight === seconds}
                accessibilityLabel={`${t(`postcard.time.${seconds}`)}, ${t(`postcard.flight.${seconds}`)}`} style={[styles.flight, flight === seconds ? styles.flightOn : null]}>
                <Txt variant="heading" color={flight === seconds ? 'primaryDeep' : 'textStrong'}>{t(`postcard.time.${seconds}`)}</Txt>
                <Txt variant="caption" color="muted">{t(`postcard.flight.${seconds}`)}</Txt>
              </Press>
            ))}
          </View>
          <Txt variant="small">{`${lands}. ${t('postcard.flightHint', { name })}`}</Txt>
        </View>
      </View>
    );
    body = (
      <KeyboardArea offset={insets.top + 60}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode={KEYBOARD_DISMISS} contentContainerStyle={[styles.page, wide ? styles.wide : null]}>
          {preview}
          {form}
        </ScrollView>
        <View style={styles.footer}>
          <Button title={t('postcard.send', { name })} icon="paper-plane" size="lg" fullWidth disabled={!text.trim()} loading={stage === 'leaving'} onPress={send} />
          {text.trim() ? null : <Txt variant="caption" center color="muted">{t('postcard.empty')}</Txt>}
          <BottomInset min={6} />
        </View>
      </KeyboardArea>
    );
  }

  return (
    <Screen maxWidth={980}>
      <View ref={root} collapsable={false} style={{ flex: 1 }} onLayout={(event) => {
        const { width: w, height: h } = event.nativeEvent.layout;
        setBox({ width: Math.round(w), height: Math.round(h) });
      }}>
        <Header title={t('postcard.title')} onBack={() => goBack(router, `/chat/${chatId}`)} />
        <View style={{ flex: 1 }}>{width > 0 ? body : null}</View>
        {stage === 'leaving' && pigeon && from ? (
          <FlyingPip ref={pip} active={focused} away style={pigeon.style} stage={pigeon.stage} personality={pigeon.personality}
            dovecote={{ x: from.x - 29, y: from.y, width: 58, height: 40 }} area={{ x: 0, y: 0, width: box.width, height: box.height }} />
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  page: { padding: 20, gap: 20 },
  wide: { flexDirection: 'row', gap: 32, alignItems: 'flex-start', paddingTop: 28 },
  sent: { alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  design: { padding: 5, gap: 4, borderRadius: 14, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.surface2 },
  designOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  flights: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flight: { flexGrow: 1, flexBasis: '45%', minHeight: 62, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 9, gap: 1 },
  flightOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  footer: { paddingHorizontal: 20, paddingTop: 10, gap: 6, borderTopWidth: 1, borderTopColor: colors.border },
}));
