import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normalisePigeonStyle, PIGEON_NAME_MAX, unlocksAtLevel, type DovecotePigeon } from '@pigeon/shared';
import { PigeonIcon } from '../../../src/art/icons';
import { chatTitle, displayName, nest as nestActions, useChat, useNest, useSettings } from '../../../src/data';
import { useErrorText, useI18n } from '../../../src/i18n';
import { goBack, returnToChat, toChatList } from '../../../src/navigation';
import { AdoptIntro, AdoptScene, AwayScene, Dovecote, EmptyNest, RequestCard, Reveal } from '../../../src/nest/Adopt';
import { DressingRoom } from '../../../src/nest/DressingRoom';
import { unlockNames } from '../../../src/nest/names';
import { NestScene, type SceneHandle } from '../../../src/nest/NestScene';
import {
  AboutCard, ActionTiles, DiaryCard, DiarySheet, ErrandCard, LevelRing, LevelSheet, overScene, SouvenirShelf, useDiary, useShowError,
} from '../../../src/nest/Panels';
import { HungerBar } from '../../../src/components/HungerBar';
import { useAway } from '../../../src/nest/useAway';
import { useBusy, useStyleEditor } from '../../../src/nest/useNestActions';
import { useRealtime } from '../../../src/realtime';
import { Button, EmptyState, IconButton, makeStyles, onHardwareBack, Screen, Skeleton, Txt, useBackCloses, useDialog, useTheme, useToast } from '../../../src/ui';
import { NATIVE_DRIVER } from '../../../src/ui/hooks';

export default function NestScreen() {
  const chatId = Number(useLocalSearchParams<{ id: string }>().id);
  const router = useRouter();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { info, gone, error: chatError } = useChat(chatId);
  const { nest, loading, error, refresh } = useNest(chatId);
  const styles = useStyles();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (gone) toChatList(router);
  }, [gone, router]);

  // Accepted elsewhere: the progress comes with the next read.
  const waitsForProgress = nest?.pigeon?.status === 'active' && !nest.progress;
  useEffect(() => {
    if (waitsForProgress) void refresh();
  }, [waitsForProgress, refresh]);

  const onLayout = useCallback((event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width)), []);
  const closed = info !== null && (info.rawStatus !== 'accepted' || info.status === 'blocked');
  const back = () => goBack(router, `/chat/${chatId}`);

  let body: React.ReactNode;
  if (closed) {
    body = (
      <Centered onBack={back}>
        <EmptyState art={<EmptyNest />} title={t('pigeon.nest')} body={t('pigeon.notInChat')} action={{ title: t('pigeon.backToChat'), onPress: () => returnToChat(router, chatId) }} />
      </Centered>
    );
  } else if (!nest || width === 0) {
    const failure = error ?? chatError;
    body = failure && !loading ? (
      <Centered onBack={back}>
        <EmptyState art={<EmptyNest />} title={t('nest.loadFailed')} body={errorText(failure)} action={{ title: t('common.retry'), onPress: () => void refresh() }} />
      </Centered>
    ) : (
      <View style={{ gap: 14 }}>
        <Loading onBack={back} />
        <View style={{ paddingHorizontal: 16, gap: 14 }}><Skeleton height={88} radius={22} /><Skeleton height={90} radius={22} /></View>
      </View>
    );
  } else {
    const people = info ? { title: chatTitle(info), group: info.kind === 'group' } : { title: '', group: false };
    body = <Nest key={nest.pigeon?.status === 'active' ? 'home' : 'empty'} chatId={chatId} width={width} partner={people.title} group={people.group} onBack={back} />;
  }
  return (
    <Screen edges={['left', 'right']} maxWidth={920}>
      <View style={[styles.root, { backgroundColor: colors.bg }]} onLayout={onLayout}>{body}</View>
    </Screen>
  );
}

/** The sky while it loads, with a way out: on a bad connection it may take long. */
function Loading({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const { top } = useSafeAreaInsets();
  return (
    <View>
      <Skeleton height={380} radius={0} />
      <IconButton icon="chevron-back" label={t('common.back')} tone="soft" onPress={onBack} style={{ position: 'absolute', left: 8, top: top + 8 }} />
    </View>
  );
}

function Centered({ children, onBack }: { children: React.ReactNode; onBack: () => void }) {
  const { t } = useI18n();
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: top }}>
      <IconButton icon="chevron-back" label={t('common.back')} onPress={onBack} style={{ margin: 8 }} />
      <View style={{ flex: 1, justifyContent: 'center' }}>{children}</View>
    </View>
  );
}

function Nest({ chatId, width, partner, group, onBack }: { chatId: number; width: number; partner: string; group: boolean; onBack: () => void }) {
  const router = useRouter();
  const { t } = useI18n();
  const { confirm, prompt } = useDialog();
  const { showToast } = useToast();
  const showError = useShowError();
  const { me } = useSettings();
  const { info } = useChat(chatId);
  const { nest, refresh } = useNest(chatId);
  const away = useAway(nest, refresh);
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const focused = useIsFocused();
  const styles = useStyles();
  const { colors } = useTheme();
  const { busy, run } = useBusy();

  const pigeon = nest?.pigeon ?? null;
  const active = pigeon?.status === 'active' ? pigeon : null;
  const progress = nest?.progress ?? null;
  const name = active?.name ?? t('avatar.pigeon');
  const { style, change } = useStyleEditor(chatId, active?.style ?? null);
  const [scenery, setScenery] = useState<string | null>(null);
  const [wardrobe, setWardrobe] = useState(false);
  const dressing = wardrobe && !away;
  const closeWardrobe = useCallback(() => setWardrobe(false), []);
  useEffect(() => {
    if (away) setWardrobe(false);
  }, [away]);
  // Back puts the clothes away first, it does not leave the nest.
  useBackCloses(dressing && focused, closeWardrobe);
  useEffect(() => {
    if (Platform.OS === 'web' || !dressing || !focused) return undefined;
    return onHardwareBack(closeWardrobe);
  }, [dressing, focused, closeWardrobe]);
  const [sheet, setSheet] = useState<'dovecote' | 'level' | 'diary' | 'reveal' | null>(null);
  const [adopting, setAdopting] = useState<number | null>(null);
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const scene = useRef<SceneHandle>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE_DRIVER }), [scrollY]);

  const diary = useDiary(chatId, `${progress?.level}|${progress?.errand?.completed}|${active?.name}|${progress?.souvenirs.reduce((n, s) => n + s.count, 0)}|${progress ? 1 : 0}`);

  // --- What the others do shows up here at once ---------------------------------------------------------
  const lastFed = useRef(0);
  const hunger = useRef(active?.hunger ?? 0);
  const nameOf = (userId: number | null) => {
    const member = info?.members.find((m) => m.user.id === userId);
    return member ? displayName(member.user) : info?.partner ? displayName(info.partner) : t('nest.someone');
  };
  useRealtime((event) => {
    if (!('chatId' in event) || event.chatId !== chatId) return;
    if (event.type === 'pigeon:petted' && event.userId !== me?.id) {
      scene.current?.react('pet', t('nest.partnerPet', { who: nameOf(event.userId), name }));
    } else if (event.type === 'pigeon:updated' && event.pigeon?.status === 'active') {
      const before = hunger.current;
      hunger.current = event.pigeon.hunger;
      if (event.pigeon.hunger < before && Date.now() - lastFed.current > 4000 && event.pigeon.name === active?.name) {
        scene.current?.react('feed', t('nest.partnerFed', { who: group ? t('nest.someone') : partner, name }));
      }
    } else if (event.type === 'pigeon:progress' && event.leveledUp) {
      setLevelUp(event.progress.level);
      scene.current?.celebrate();
    }
  });
  useEffect(() => {
    if (active) hunger.current = active.hunger;
  }, [active]);

  // "+10 XP" over its head when the bond grows.
  const xp = useRef(progress?.xp ?? null);
  useEffect(() => {
    const now = progress?.xp ?? null;
    if (now !== null && xp.current !== null && now > xp.current) scene.current?.floatText(`+${now - xp.current} XP`);
    xp.current = now;
  }, [progress?.xp]);

  useEffect(() => {
    if (levelUp === null) return undefined;
    const timer = setTimeout(() => setLevelUp(null), 7000);
    return () => clearTimeout(timer);
  }, [levelUp]);

  // --- What I do --------------------------------------------------------------------------------------------
  const canPet = useRef(false);
  canPet.current = Boolean(progress?.canPet);
  const pet = useCallback(() => {
    // It always enjoys it. The server only needs to know about the ones that count.
    if (!canPet.current) return;
    canPet.current = false;
    nestActions.pet(chatId).catch((err: { code?: string }) => {
      if (err?.code !== 'pigeon.pet_too_soon') showError(err);
    });
  }, [chatId, showError]);
  const feed = useCallback(() => {
    lastFed.current = Date.now();
    nestActions.feed(chatId).catch(showError);
  }, [chatId, showError]);

  const pickScenery = (next: string) => {
    setScenery(next);
    void nestActions.scenery(chatId, next).catch(showError).finally(() => setScenery(null));
  };
  const adopt = (candidate: DovecotePigeon) => {
    setAdopting(candidate.id);
    void run('request', () => nestActions.adopt(chatId, candidate.id)).then((ok) => {
      setAdopting(null);
      if (ok) setSheet(null);
    });
  };
  // Marked before the call: a first adoption replaces this component as soon as the pigeon is here.
  const accept = () => {
    reveals.add(chatId);
    void run('accept', () => nestActions.accept(chatId)).then((ok) => {
      if (!ok) reveals.delete(chatId);
      else if (takeReveal(chatId)) setReveal(true);
    });
  };
  const decline = () => void run('decline', () => nestActions.decline(chatId)).then((ok) => ok && showToast(t('nest.declined')));
  const cancel = () => void run('cancel', () => nestActions.cancel(chatId)).then((ok) => ok && showToast(t('nest.withdrawn')));
  const rename = async () => {
    const next = await prompt({ title: t('nest.renameTitle'), body: t('nest.renameBody'), initial: active?.name ?? '', maxLength: PIGEON_NAME_MAX, confirmLabel: t('common.save') });
    if (!next || next === active?.name) return;
    if (await run('rename', () => nestActions.rename(chatId, next))) showToast(t('nest.renamed', { name: next }), { tone: 'success' });
  };
  const swap = async () => {
    if (await confirm({ title: t('pigeon.dovecoteSwapTitle'), body: t('nest.swapNote', { old: name }), confirmLabel: t('pigeon.dovecoteOpen') })) setSheet('dovecote');
  };
  const go = (where: 'chat' | 'game' | 'postcard') => {
    if (where === 'chat') returnToChat(router, chatId);
    else router.push(`/${where === 'game' ? 'games' : 'postcard'}/${chatId}` as never);
  };

  // The adoption swaps this component for a new one, so the first meeting is remembered outside of it.
  const [reveal, setReveal] = useState(() => takeReveal(chatId));

  const room = Math.min(window.height, 1100);
  const sceneHeight = Math.round(dressing ? Math.max(270, Math.min(340, room * 0.4)) : Math.max(360, Math.min(500, room * 0.55)));
  const twoColumns = width >= 720;
  const top = insets.top + 8;

  const topBar = (
    <View pointerEvents="box-none" style={[styles.topBar, { paddingTop: top }]}>
      {/* Once the page slides under it, the title gets a bar of its own. */}
      <Animated.View pointerEvents="none" testID="nest-bar" style={[styles.bar, { opacity: dressing ? 0 : scrollY.interpolate({ inputRange: [sceneHeight - top - 110, sceneHeight - top - 70], outputRange: [0, 1], extrapolate: 'clamp' }) }]} />
      <IconButton icon="chevron-back" label={t('common.back')} tone="soft" onPress={dressing ? closeWardrobe : onBack} style={styles.floating} iconSize={24} />
      {active ? (
        <View style={styles.nameTag}>
          <Txt variant="title" numberOfLines={1} style={{ fontSize: 18, lineHeight: 22 }}>{name}</Txt>
          <Txt variant="caption" color="muted" numberOfLines={1}>{`${t(`pigeon.personality.${active.personality ?? 'unknown'}`)} · ${t(`pigeon.stage.${active.stage}`)}`}</Txt>
        </View>
      ) : <View style={{ flex: 1 }} />}
      {active && progress ? <LevelRing progress={progress} onPress={() => setSheet('level')} />
        : <IconButton icon="chatbubble-ellipses-outline" label={t('pigeon.backToChat')} tone="soft" style={styles.floating} onPress={() => returnToChat(router, chatId)} />}
    </View>
  );

  const sheets = (
    <Dovecote visible={sheet === 'dovecote'} swap={active !== null} busyId={adopting} onClose={() => setSheet(null)} onPick={adopt} />
  );

  if (!active || !style) {
    const pending = pigeon?.pending ?? null;
    const asked = pending ? { ...pending.candidate, requestedByMe: pending.requestedByMe }
      : pigeon ? { name: name === t('avatar.pigeon') ? pigeon.name ?? name : name, personality: pigeon.personality ?? 'chaotic', stage: pigeon.stage, style: pigeon.style, requestedByMe: pigeon.requestedByMe } as const
        : null;
    return (
      <>
        <Animated.ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}>
          <AdoptScene width={width} height={Math.round(sceneHeight * (asked ? 0.66 : 0.84))} candidates={asked ? [] : nest?.candidates ?? []} onOpen={() => setSheet('dovecote')} />
          <View style={[styles.lift, { padding: 20 }]}>
            {asked ? (
              <RequestCard pigeon={asked} currentName={null} who={group ? t('nest.someone') : partner} group={group} busy={busy} onAccept={accept} onDecline={decline} onCancel={cancel} />
            ) : <AdoptIntro onOpen={() => setSheet('dovecote')} />}
          </View>
        </Animated.ScrollView>
        {topBar}
        {sheets}
      </>
    );
  }

  const openAlbum = () => router.push(`/chat/${chatId}/postcards` as never);
  const cards = [
    progress ? <ErrandCard key="errand" progress={progress} name={name} onGo={go} /> : null,
    progress ? <SouvenirShelf key="shelf" souvenirs={progress.souvenirs} name={name} perRow={width < 340 ? 3 : 4} onAlbum={openAlbum} /> : null,
  ];
  const cardsRight = [
    <DiaryCard key="diary" diary={diary} onOpen={() => setSheet('diary')} />,
    <AboutCard key="about" pigeon={active} name={name} canSwap={!active.pending && !away} onRename={() => void rename()} onSwap={() => void swap()} />,
  ];

  return (
    <>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} stickyHeaderIndices={dressing ? [0] : undefined} contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}>
        <View>
          {away ? <AwayScene width={width} height={sceneHeight} scenery={progress?.scenery ?? 'rooftop'} /> : <NestScene
            ref={scene} pigeon={active} style={normalisePigeonStyle(style)} scenery={scenery ?? progress?.scenery ?? 'rooftop'} width={width} height={sceneHeight}
            active={focused} topInset={top} onPet={pet} onFeed={feed} quiet={dressing} scrollY={dressing ? undefined : scrollY}
          />}
        </View>
        <View style={[styles.lift, dressing ? { marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 } : null]}>
          {dressing && progress ? (
            <DressingRoom style={style} stage={active.stage} scenery={scenery ?? progress.scenery} level={progress.level} kept={progress.kept} onStyle={change} onScenery={pickScenery} onClose={closeWardrobe} />
          ) : (
            <>
              {levelUp ? (
                <View style={styles.levelUp} accessibilityLiveRegion="polite">
                  <PigeonIcon name="level" size={34} color="#5A1F33" accent="#FFFFFF" />
                  <View style={{ flex: 1 }}>
                    <Txt variant="title" color="onPink">{t('nest.levelUp', { level: levelUp })}</Txt>
                    <Txt variant="label" color="onPink">
                      {unlockNames(unlocksAtLevel(levelUp), t) ? t('nest.levelUpNew', { things: unlockNames(unlocksAtLevel(levelUp), t) }) : t('nest.levelUpBody', { name })}
                    </Txt>
                  </View>
                </View>
              ) : null}
              {active.pending ? (
                <RequestCard pigeon={{ ...active.pending.candidate, requestedByMe: active.pending.requestedByMe }} currentName={name} who={group ? t('nest.someone') : partner}
                  group={group} busy={busy} onAccept={accept} onDecline={decline} onCancel={cancel} />
              ) : null}
              {away ? (
                <View style={styles.away} accessibilityLiveRegion="polite">
                  <PigeonIcon name="postcards" size={30} color={colors.primaryDeep} accent={colors.pink} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt variant="title">{t('nest.awayTitle', { name })}</Txt>
                    <Txt color="muted" testID="nest-back-at">{away.back}</Txt>
                  </View>
                </View>
              ) : null}
              <HungerBar hunger={active.hunger} large />
              {away ? null : <Txt color="muted">{t(`pigeon.mood.${active.personality ?? 'chaotic'}.${active.hunger >= 80 ? 'desperate' : active.hunger >= 40 ? 'hungry' : 'content'}` as 'pigeon.mood.lazy.content')}</Txt>}
              <ActionTiles actions={[
                { key: 'postcard', icon: 'postcards', label: t('nest.postcard'), disabled: away !== null, onPress: () => go('postcard') },
                { key: 'games', icon: 'games', label: t('nest.games'), disabled: away !== null, onPress: () => go('game') },
                { key: 'dress', icon: 'shirt', label: t('nest.dress'), disabled: away !== null, onPress: () => setWardrobe(true) },
                { key: 'diary', icon: 'diary', label: t('nest.diary'), onPress: () => setSheet('diary') },
              ]} />
              {twoColumns ? (
                <View style={styles.columns}><View style={styles.column}>{cards}</View><View style={styles.column}>{cardsRight}</View></View>
              ) : [...cards, ...cardsRight]}
              {away ? null : <Button title={t('nest.fly')} icon="paper-plane-outline" variant="ghost" onPress={() => scene.current?.fly()} />}
            </>
          )}
        </View>
      </Animated.ScrollView>
      {topBar}
      {sheets}
      {progress ? <LevelSheet visible={sheet === 'level'} onClose={() => setSheet(null)} progress={progress} /> : null}
      <DiarySheet visible={sheet === 'diary'} onClose={() => setSheet(null)} name={name} diary={diary} />
      <Reveal visible={reveal} pigeon={active} onClose={() => setReveal(false)} />
    </>
  );
}

const reveals = new Set<number>();
const takeReveal = (chatId: number) => reveals.delete(chatId);

const useStyles = makeStyles(({ colors, shadow }) => ({
  root: { flex: 1, overflow: 'hidden' },
  bar: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.bg, borderBottomWidth: 1, borderBottomColor: colors.border },
  away: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.primarySoft, borderRadius: 22, padding: 16 },
  topBar: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Over a picture that may be a night sky: lighter than the page, with an edge.
  floating: { ...overScene(colors), ...shadow.sm },
  nameTag: { flexShrink: 1, marginRight: 'auto', ...overScene(colors), borderRadius: 22, paddingHorizontal: 16, paddingVertical: 5, minHeight: 44, justifyContent: 'center', ...shadow.sm },
  // The page slides over the lower edge of the picture.
  lift: { marginTop: -22, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: colors.bg, padding: 16, paddingTop: 20, gap: 14 },
  columns: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0, gap: 14 },
  levelUp: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.pink, borderRadius: 22, padding: 14 },
}));
