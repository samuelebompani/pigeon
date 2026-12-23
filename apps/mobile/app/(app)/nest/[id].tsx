import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  behaviourProfile,
  hungerBand,
  normalisePigeonStyle,
  PIGEON_ACCESSORY_ZONES,
  PIGEON_COLORS,
  PIGEON_EYE_COLORS,
  PIGEON_FOODS,
  type ChatState,
  type PigeonAction,
  type PigeonAnimation,
  type PigeonState,
  type PigeonStyle,
} from '@pigeon/shared';
import { Screen } from '../../../src/components/Screen';
import { Pip } from '../../../src/components/Pip';
import { Button } from '../../../src/components/Button';
import { HungerBar } from '../../../src/components/HungerBar';
import { Avatar } from '../../../src/components/Avatar';
import { PersonalityReveal } from '../../../src/components/PersonalityReveal';
import { DovecoteSheet } from '../../../src/components/DovecoteSheet';
import { api } from '../../../src/api';
import { useErrorText, useI18n } from '../../../src/i18n';
import { useAuth } from '../../../src/auth';
import { useRealtime } from '../../../src/realtime';
import { useToast } from '../../../src/toast';
import { colors, fonts, PIGEON_COLOR_SWATCH, PIGEON_EYE_SWATCH, radius, shadow } from '../../../src/theme';

const FOOD_EMOJI: Record<string, string> = {
  panettone: '🍰',
  pandoro: '⭐',
  pane: '🍞',
  pizza: '🍕',
  cornetto: '🥐',
  biscotto: '🍪',
  mais: '🌽',
  semi: '🌻',
};

const ROAM_DISTANCE = 28;

export default function NestScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const chatId = Number(params.id);
  const router = useRouter();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { session } = useAuth();

  const [chat, setChat] = useState<ChatState | null>(null);
  const [pigeon, setPigeon] = useState<PigeonState | null>(null);
  const [style, setStyle] = useState<PigeonStyle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [previewAnim, setPreviewAnim] = useState<PigeonAnimation | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [idleIndex, setIdleIndex] = useState(0);
  const [roaming, setRoaming] = useState(false);
  const [facingLeft, setFacingLeft] = useState(false);

  const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const roamTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roamX = useRef(new Animated.Value(0)).current;
  const roamPos = useRef(0);
  // Style edits are applied optimistically and sent serially, coalescing rapid taps.
  const styleQueueRef = useRef<{ running: boolean; pending: PigeonStyle | null }>({ running: false, pending: null });
  const styleRef = useRef<PigeonStyle | null>(null);

  const applyPigeon = useCallback((next: PigeonState | null) => {
    setPigeon(next);
    styleRef.current = next?.style ?? null;
    setStyle(next?.style ?? null);
  }, []);

  const load = useCallback(
    async (initial = false) => {
      if (!Number.isFinite(chatId)) {
        setError(t('error.chat.not_found'));
        setLoading(false);
        return;
      }
      try {
        const state = await api<ChatState>(`/api/chats/${chatId}`);
        setChat(state);
        applyPigeon(state.pigeon);
        setError(null);
      } catch (err) {
        if (initial) setError(errorText(err));
        else showToast(errorText(err), { tone: 'error' });
      } finally {
        setLoading(false);
      }
    },
    [applyPigeon, chatId, errorText, showToast, t],
  );

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  useEffect(
    () => () => {
      if (animTimer.current) clearTimeout(animTimer.current);
      feedTimers.current.forEach(clearTimeout);
      feedTimers.current = [];
    },
    [],
  );

  useRealtime((event) => {
    if (!('chatId' in event) || event.chatId !== chatId) return;
    if (event.type === 'pigeon:updated') {
      setPigeon(event.pigeon);
      const queue = styleQueueRef.current;
      // Don't clobber local optimistic edits while a style save is still in flight.
      if (!queue.running && queue.pending === null) {
        styleRef.current = event.pigeon?.style ?? null;
        setStyle(event.pigeon?.style ?? null);
      }
    } else if (event.type === 'message:new' && event.message.userId === null) {
      // Pip cooed: briefly show the coo animation.
      setPreviewAnim('coo');
      if (animTimer.current) clearTimeout(animTimer.current);
      animTimer.current = setTimeout(() => setPreviewAnim(null), 1800);
    } else if (event.type === 'chat:updated') {
      void load(false);
    }
  });

  const playAnimation = useCallback((animation: PigeonAnimation, durationMs: number) => {
    feedTimers.current.forEach(clearTimeout);
    feedTimers.current = [];
    setPreviewAnim(animation);
    if (animTimer.current) clearTimeout(animTimer.current);
    animTimer.current = setTimeout(() => setPreviewAnim(null), durationMs);
  }, []);

  // Each personality eats its own way: a peck then munching, a dance then munching, sleep then munching...
  const playFeedSequence = useCallback(() => {
    const sequence = behaviourProfile(pigeon?.personality, pigeon?.stage).feedAnimations;
    if (animTimer.current) clearTimeout(animTimer.current);
    feedTimers.current.forEach(clearTimeout);
    feedTimers.current = [];
    setPreviewAnim(sequence[0] ?? 'eat');
    feedTimers.current.push(setTimeout(() => setPreviewAnim('eat'), 1300));
    feedTimers.current.push(setTimeout(() => setPreviewAnim(null), 1300 + 2600));
  }, [pigeon?.personality, pigeon?.stage]);

  const pigeonAction = useCallback(
    async (action: PigeonAction, successMessage?: string, extra?: Record<string, unknown>) => {
      if (busy) return;
      setBusy(action);
      try {
        await api(`/api/chats/${chatId}/pigeon`, { method: 'POST', body: { action, ...extra } });
        if (successMessage) showToast(successMessage, { tone: 'success' });
        if (action === 'feed' && pigeon?.name) playFeedSequence();
        // Refresh from the server so the UI updates even if a WebSocket event is missed.
        await load(false);
        if (action === 'accept') setRevealOpen(true);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setBusy(null);
      }
    },
    [busy, chatId, errorText, load, pigeon?.name, playFeedSequence, showToast],
  );

  const pickFromDovecote = useCallback(
    (poolId: number) => {
      setPickerOpen(false);
      void pigeonAction('request', t('pigeon.requested'), { poolId });
    },
    [pigeonAction, t],
  );

  const syncStyleQueue = useCallback(async () => {
    const queue = styleQueueRef.current;
    if (queue.running) return;
    queue.running = true;
    try {
      while (queue.pending) {
        const payload = queue.pending;
        queue.pending = null;
        try {
          await api(`/api/chats/${chatId}/pigeon`, { method: 'POST', body: { action: 'style', style: payload } });
        } catch (err) {
          queue.pending = null;
          showToast(errorText(err), { tone: 'error' });
          await load(false);
          break;
        }
      }
    } finally {
      queue.running = false;
    }
  }, [chatId, errorText, load, showToast]);

  const patchStyle = useCallback(
    (patch: Partial<PigeonStyle>) => {
      const base = styleRef.current;
      if (!base) return;
      const next = normalisePigeonStyle({ ...base, ...patch } as unknown as Record<string, unknown>);
      styleRef.current = next;
      setStyle(next);
      styleQueueRef.current.pending = next;
      void syncStyleQueue();
    },
    [syncStyleQueue],
  );

  const toggleAccessory = useCallback(
    (zone: string, option: string | null) => {
      const current = styleRef.current;
      if (!current) return;
      const zoneOptions = PIGEON_ACCESSORY_ZONES[zone] ?? [];
      const others = current.accessories.filter((acc) => !zoneOptions.includes(acc));
      const currentlySelected = current.accessories.find((acc) => zoneOptions.includes(acc)) ?? null;
      const nextAccessories = option === null || option === currentlySelected ? others : [...others, option];
      patchStyle({ accessories: nextAccessories });
    },
    [patchStyle],
  );

  const personalityKey = pigeon?.personality ?? 'chaotic';
  const lifeStage = pigeon?.stage ?? 'adult';
  const profile = useMemo(
    () => behaviourProfile(personalityKey, lifeStage),
    [personalityKey, lifeStage],
  );

  useEffect(() => {
    setIdleIndex(0);
  }, [personalityKey]);

  // While hanging out, Pip cycles through the animations that fit its personality.
  useEffect(() => {
    if (!pigeon || pigeon.status !== 'active' || previewAnim) return;
    const timer = setInterval(() => {
      setIdleIndex((index) => (index + 1) % profile.idleAnimations.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [pigeon?.status, personalityKey, previewAnim, profile]);

  const baseAnimation: PigeonAnimation = useMemo(() => {
    if (!pigeon || pigeon.status !== 'active') return 'idle';
    if (hungerBand(pigeon.hunger) === 'desperate') return 'sad';
    return profile.idleAnimations[idleIndex % profile.idleAnimations.length];
  }, [pigeon, profile, idleIndex]);

  const canRoam = Boolean(pigeon && pigeon.status === 'active' && baseAnimation !== 'sad' && !previewAnim);

  // Pip occasionally strolls left and right around the nest.
  useEffect(() => {
    if (!canRoam) {
      if (roamTimer.current) clearTimeout(roamTimer.current);
      roamTimer.current = null;
      roamX.stopAnimation();
      roamX.setValue(0);
      roamPos.current = 0;
      setRoaming(false);
      setFacingLeft(false);
      return;
    }
    let cancelled = false;
    const schedule = (delay: number) => {
      if (roamTimer.current) clearTimeout(roamTimer.current);
      roamTimer.current = setTimeout(() => {
        if (cancelled) return;
        const target = roamPos.current > 0 ? -ROAM_DISTANCE : ROAM_DISTANCE;
        setFacingLeft(target < 0);
        setRoaming(true);
        Animated.timing(roamX, {
          toValue: target,
          duration: 3400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (cancelled || !finished) return;
          roamPos.current = target;
          setRoaming(false);
          schedule(4500 + Math.random() * 4500);
        });
      }, delay);
    };
    schedule(4500 + Math.random() * 4000);
    return () => {
      cancelled = true;
      if (roamTimer.current) clearTimeout(roamTimer.current);
      roamX.stopAnimation();
    };
  }, [canRoam, roamX]);

  const displayAnimation: PigeonAnimation = previewAnim ?? (roaming ? 'walk' : baseAnimation);

  if (loading && !chat) {
    return (
      <Screen>
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Screen>
    );
  }

  if (!chat) {
    return (
      <Screen>
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>{error ?? t('common.error')}</Text>
          <Button
            title={t('common.retry')}
            onPress={() => {
              setLoading(true);
              void load(true);
            }}
          />
          <Button title={t('common.back')} variant="secondary" onPress={() => router.replace('/home' as never)} />
        </View>
      </Screen>
    );
  }

  const partner = chat.partner;
  const name = pigeon?.status === 'active' && pigeon.name ? pigeon.name : 'Pip';
  const band = pigeon ? hungerBand(pigeon.hunger) : 'content';

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(`/chat/${chatId}` as never))}
          hitSlop={10}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Ionicons name="chevron-back" size={24} color={colors.textStrong} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center', minWidth: 0, paddingHorizontal: 6 }}>
          <Text style={styles.headerEyebrow}>{t('pigeon.nest')}</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {t('pigeon.nestTitle', { name })}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push(`/chat/${chatId}` as never)}
          hitSlop={10}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={t('pigeon.backToChat')}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.primaryDeep} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {chat.rawStatus !== 'accepted' || chat.status === 'blocked' ? (
          <View style={styles.emptyCard}>
            <Text style={styles.mutedText}>{t('pigeon.notInChat')}</Text>
            <Button title={t('pigeon.backToChat')} onPress={() => router.push(`/chat/${chatId}` as never)} />
          </View>
        ) : !pigeon ? (
          <View style={styles.heroCard}>
            <Pip animation="hop" size={170} />
            <View style={styles.rowCenter}>
              {session?.user ? (
                <Avatar emoji={session.user.avatarEmoji} color={session.user.avatarColor} size={28} />
              ) : null}
              <Avatar emoji={partner.avatarEmoji} color={partner.avatarColor} size={28} />
            </View>
            <Text style={styles.emptyTitle}>{t('pigeon.adoptShort')}</Text>
            <Text style={styles.mutedText}>{t('pigeon.adoptBody')}</Text>
            <Button
              title={t('pigeon.adopt')}
              loading={busy === 'request'}
              onPress={() => setPickerOpen(true)}
            />
          </View>
        ) : pigeon.status === 'pending' ? (
          <View style={styles.heroCard}>
            <Pip
              animation={pigeon.requestedByMe ? 'sleep' : 'hop'}
              size={170}
              style={pigeon.style}
            />
            <Text style={styles.emptyTitle}>{pigeon.name ?? 'Pip'}</Text>
            <View style={styles.chipRow}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>
                  {t(`pigeon.personality.${pigeon.personality ?? 'unknown'}`)}
                </Text>
              </View>
              <View style={[styles.chip, styles.chipHunger]}>
                <Text style={[styles.chipText, { color: colors.woodStrong }]}>
                  {t(`pigeon.stage.${pigeon.stage ?? 'adult'}`)}
                </Text>
              </View>
            </View>
            <Text style={styles.mutedText}>
              {pigeon.requestedByMe
                ? t('pigeon.pendingWaiting', { username: partner.username })
                : t('pigeon.pendingWants', { username: partner.username })}
            </Text>
            <Text style={styles.mutedSmall}>
              {pigeon.requestedByMe ? t('pigeon.pendingWaitingBody') : t('pigeon.pendingWantsBody')}
            </Text>
            {pigeon.requestedByMe ? (
              <Button
                title={t('home.cancelRequest')}
                variant="secondary"
                loading={busy === 'cancel'}
                onPress={() => pigeonAction('cancel', t('chat.requestCancelled'))}
              />
            ) : (
              <View style={styles.rowButtons}>
                <Button
                  title={t('pigeon.acceptAdopt')}
                  variant="success"
                  loading={busy === 'accept'}
                  onPress={() => pigeonAction('accept', t('pigeon.adopted'))}
                />
                <Button
                  title={t('home.decline')}
                  variant="danger"
                  disabled={busy !== null}
                  onPress={() => pigeonAction('decline', t('chat.requestDeclined'))}
                />
              </View>
            )}
          </View>
        ) : (
          <>
            {/* Hero */}
            <View style={styles.heroCard}>
              <View style={styles.pipStage}>
                <Animated.View style={{ transform: [{ translateX: roamX }] }}>
                  <View style={{ transform: [{ scaleX: facingLeft ? -1 : 1 }] }}>
                    <Pip animation={displayAnimation} size={200} style={style} speed={profile.animationSpeed} />
                  </View>
                </Animated.View>
              </View>
              <Text style={styles.name}>{name}</Text>
              <View style={styles.chipRow}>
                <View style={styles.chip}>
                  <Text style={styles.chipText}>
                    {t(`pigeon.personality.${pigeon.personality ?? 'unknown'}`)}
                  </Text>
                </View>
                <View style={[styles.chip, styles.chipHunger]}>
                  <Text style={[styles.chipText, { color: colors.woodStrong }]}>
                    {t(`pigeon.hunger.${band}`)}
                  </Text>
                </View>
                <View style={[styles.chip, styles.chipAge]}>
                  <Text style={[styles.chipText, { color: colors.woodStrong }]}>
                    {t(`pigeon.stage.${pigeon.stage ?? 'adult'}`)}
                  </Text>
                </View>
              </View>

              {/* What Pip is up to right now, narrated in character */}
              <View style={styles.moodBox}>
                <Text style={styles.moodText}>
                  {t(`pigeon.mood.${personalityKey}.${band}`)}
                </Text>
              </View>

              <Text style={styles.personalityDesc}>
                {t(`pigeon.personalityDesc.${personalityKey}`)}
              </Text>
              <View style={styles.traitsRow}>
                {[1, 2, 3].map((index) => (
                  <View key={index} style={styles.traitChip}>
                    <Text style={styles.traitChipText}>
                      {t(`pigeon.trait.${personalityKey}.${index}`)}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={styles.hungerBox}>
                <View style={styles.hungerRow}>
                  <Text style={styles.hungerLabel}>{t('pigeon.hunger')}</Text>
                  <Text style={styles.hungerValue}>
                    {t('pigeon.hungerPercent', { percent: pigeon.hunger })}
                  </Text>
                </View>
                <HungerBar hunger={pigeon.hunger} showLabel={false} />
                {pigeon.hunger >= 100 ? (
                  <Text style={styles.mutedSmall}>{t('pigeon.hungerFull')}</Text>
                ) : null}
              </View>

              <View style={styles.rowButtons}>
                <Button
                  title={t('pigeon.feed', { name })}
                  left={<Text style={{ fontSize: 16 }}>🌽</Text>}
                  loading={busy === 'feed'}
                  onPress={() => pigeonAction('feed', t('pigeon.fed', { name }))}
                />
                <Button
                  title={t('pigeon.fly')}
                  variant="secondary"
                  onPress={() =>
                    playAnimation(
                      profile.flyAnimation,
                      profile.flyAnimation === 'hop' ? 1700 : 2500,
                    )
                  }
                />
              </View>
              {pigeon.pending ? null : (
                <Button
                  title={t('pigeon.swap')}
                  variant="ghost"
                  size="sm"
                  onPress={() => setPickerOpen(true)}
                />
              )}
            </View>

            {/* Pending swap: the old pigeon leaves only if the partner accepts. */}
            {pigeon.pending ? (
              <View style={styles.requestCard}>
                <View style={styles.requestHead}>
                  <Pip
                    animation={pigeon.pending.requestedByMe ? 'sleep' : 'hop'}
                    size={96}
                    style={pigeon.pending.candidate.style}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={styles.requestName} numberOfLines={1}>
                      {pigeon.pending.candidate.name}
                    </Text>
                    <Text style={styles.mutedSmall}>
                      {t(`pigeon.personality.${pigeon.pending.candidate.personality}`)} ·{' '}
                      {t(`pigeon.stage.${pigeon.pending.candidate.stage}`)}
                    </Text>
                    <Text style={styles.mutedSmall}>
                      {pigeon.pending.requestedByMe
                        ? t('pigeon.pendingWaiting', { username: partner.username })
                        : t('pigeon.pendingSwapWants', { username: partner.username })}
                    </Text>
                    <Text style={styles.mutedSmall}>
                      {t('pigeon.pendingSwapNote', { name })}
                    </Text>
                  </View>
                </View>
                {pigeon.pending.requestedByMe ? (
                  <Button
                    title={t('home.cancelRequest')}
                    variant="secondary"
                    loading={busy === 'cancel'}
                    onPress={() => pigeonAction('cancel', t('chat.requestCancelled'))}
                  />
                ) : (
                  <View style={styles.rowButtons}>
                    <Button
                      title={t('home.accept')}
                      variant="success"
                      loading={busy === 'accept'}
                      onPress={() => pigeonAction('accept', t('pigeon.adopted'))}
                    />
                    <Button
                      title={t('home.decline')}
                      variant="danger"
                      disabled={busy !== null}
                      onPress={() => pigeonAction('decline', t('chat.requestDeclined'))}
                    />
                  </View>
                )}
              </View>
            ) : null}

            {/* Style editor */}
            {style ? (
              <View style={styles.styleCard}>
                <Text style={styles.sectionTitle}>{t('pigeon.styleTitle')}</Text>
                <Text style={styles.mutedSmall}>{t('pigeon.styleIntro')}</Text>

                <Text style={styles.groupTitle}>{t('pigeon.styleColor')}</Text>
                <View style={styles.wrap}>
                  {PIGEON_COLORS.map((color) => {
                    const active = style.color === color;
                    return (
                      <Pressable
                        key={color}
                        onPress={() => patchStyle({ color })}
                        style={[styles.swatchChip, active ? styles.swatchChipActive : null]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <View
                          style={[
                            styles.swatchDot,
                            { backgroundColor: PIGEON_COLOR_SWATCH[color] },
                            color === 'bianco' ? { borderWidth: 1, borderColor: colors.borderStrong } : null,
                          ]}
                        />
                        <Text style={[styles.swatchText, active ? styles.swatchTextActive : null]}>
                          {t(`pip.color.${color}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.groupTitle}>{t('pigeon.styleEyes')}</Text>
                <View style={styles.wrap}>
                  <Pressable
                    onPress={() => patchStyle({ eyes: null })}
                    style={[styles.swatchChip, style.eyes === null ? styles.swatchChipActive : null]}
                    accessibilityRole="button"
                  >
                    <View style={[styles.swatchDot, styles.swatchDotNone]} />
                    <Text style={[styles.swatchText, style.eyes === null ? styles.swatchTextActive : null]}>
                      {t('pigeon.styleEyesDefault')}
                    </Text>
                  </Pressable>
                  {PIGEON_EYE_COLORS.map((eye) => {
                    const active = style.eyes === eye;
                    return (
                      <Pressable
                        key={eye}
                        onPress={() => patchStyle({ eyes: eye })}
                        style={[styles.swatchChip, active ? styles.swatchChipActive : null]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <View style={[styles.swatchDot, { backgroundColor: PIGEON_EYE_SWATCH[eye] }]} />
                        <Text style={[styles.swatchText, active ? styles.swatchTextActive : null]}>
                          {t(`pip.eye.${eye}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.groupTitle}>{t('pigeon.styleFood')}</Text>
                <View style={styles.wrap}>
                  {PIGEON_FOODS.map((food) => {
                    const active = style.food === food;
                    return (
                      <Pressable
                        key={food}
                        onPress={() => patchStyle({ food })}
                        style={[styles.swatchChip, active ? styles.swatchChipActive : null]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text style={styles.foodEmoji}>{FOOD_EMOJI[food] ?? '🍽️'}</Text>
                        <Text style={[styles.swatchText, active ? styles.swatchTextActive : null]}>
                          {t(`pip.food.${food}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {Object.entries(PIGEON_ACCESSORY_ZONES).map(([zone, options]) => {
                  const selectedInZone = style.accessories.find((acc) => options.includes(acc)) ?? null;
                  return (
                    <View key={zone}>
                      <Text style={styles.groupTitle}>{t(`pigeon.styleZone.${zone}`)}</Text>
                      <View style={styles.wrap}>
                        <Pressable
                          onPress={() => toggleAccessory(zone, null)}
                          style={[styles.swatchChip, selectedInZone === null ? styles.swatchChipActive : null]}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.swatchText, selectedInZone === null ? styles.swatchTextActive : null]}>
                            {t('pigeon.styleNone')}
                          </Text>
                        </Pressable>
                        {options.map((option) => {
                          const active = selectedInZone === option;
                          return (
                            <Pressable
                              key={option}
                              onPress={() => toggleAccessory(zone, option)}
                              style={[styles.swatchChip, active ? styles.swatchChipActive : null]}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                            >
                              <Text style={[styles.swatchText, active ? styles.swatchTextActive : null]}>
                                {t(`pip.acc.${option}`)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <PersonalityReveal visible={revealOpen} pigeon={pigeon} onClose={() => setRevealOpen(false)} />
      <DovecoteSheet
        visible={pickerOpen}
        mode={pigeon?.status === 'active' ? 'swap' : 'adopt'}
        busy={busy === 'request'}
        onClose={() => setPickerOpen(false)}
        onPick={pickFromDovecote}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  headerEyebrow: { fontFamily: fonts.mono, fontSize: 10, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  headerTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
  scroll: { padding: 16, paddingBottom: 40, gap: 14 },
  heroCard: {
    backgroundColor: colors.woodPale,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.woodSoft,
    padding: 18,
    alignItems: 'center',
    gap: 10,
    ...shadow.sm,
  },
  pipStage: {
    width: '100%',
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: -6,
  },
  name: { fontFamily: fonts.displayBold, fontSize: 26, color: colors.woodStrong, letterSpacing: -0.3 },
  chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' },
  chip: {
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  chipHunger: { backgroundColor: colors.woodSoft, borderColor: colors.woodSoft },
  chipAge: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  chipText: { fontFamily: fonts.medium, fontSize: 12, color: colors.primaryDeep },
  moodBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.woodSoft,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxWidth: 360,
    marginTop: 2,
  },
  moodText: {
    fontFamily: fonts.regular,
    fontStyle: 'italic',
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.woodStrong,
    textAlign: 'center',
  },
  personalityDesc: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 360,
  },
  traitsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  traitChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  traitChipText: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.text },
  requestCard: {
    backgroundColor: colors.neckSoft,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: '#c9e3dd',
    padding: 14,
    gap: 10,
  },
  requestHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  requestName: { fontFamily: fonts.displayBold, fontSize: 19, color: colors.woodStrong },
  hungerBox: { width: '100%', gap: 5, marginTop: 4 },
  hungerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hungerLabel: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  hungerValue: { fontFamily: fonts.semibold, fontSize: 13, color: colors.woodStrong },
  rowButtons: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  rowCenter: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: -10 },
  emptyCard: {
    backgroundColor: colors.surface2,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  emptyTitle: { fontFamily: fonts.display, fontSize: 20, color: colors.textStrong, textAlign: 'center' },
  mutedText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 21, maxWidth: 360 },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  errorTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.textStrong, textAlign: 'center' },
  styleCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 8,
    ...shadow.sm,
  },
  sectionTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.textStrong },
  groupTitle: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 8,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  swatchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  swatchChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  swatchDot: { width: 14, height: 14, borderRadius: 7 },
  swatchDotNone: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.faint, borderStyle: 'dashed' },
  swatchText: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  swatchTextActive: { color: colors.white },
  foodEmoji: { fontSize: 14 },
});
