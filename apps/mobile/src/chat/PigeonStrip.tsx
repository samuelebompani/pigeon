import React, { useEffect, useRef, useState } from 'react';
import { Image, View, type LayoutChangeEvent } from 'react-native';
import type { PigeonState } from '@pigeon/shared';
import { DovecoteSheet } from '../components/DovecoteSheet';
import type { PerchRect } from '../components/FlyingPip';
import { HungerBar } from '../components/HungerBar';
import { PersonalityReveal } from '../components/PersonalityReveal';
import { PipPoster } from '../components/PipPoster';
import { nest as nestActions, useNest } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { useAway } from '../nest/useAway';
import { makeStyles } from '../theme';
import { Badge, Button, Press, Txt, useDialog, useToast } from '../ui';

const DOVECOTE = require('../../assets/dovecote.png') as number;

/**
 * The pigeon's corner of the chat: adopt one, answer a request, or see how yours is doing and look after it.
 * The bird itself is FlyingPip, drawn over everything and resting on this dovecote.
 */
export function PigeonStrip({ chatId, pigeon, partnerName, away, onAway, onPerch, onFly, onOpenNest }: {
  chatId: number; pigeon: PigeonState | null; partnerName: string;
  /** Out with a postcard: when it lands, in words. */
  away: string | null;
  /** When it lands, from the nest: the postcard itself may be older than the messages on screen. */
  onAway: (until: string | null) => void;
  /** Where the roof is, inside the strip. */
  onPerch: (rect: PerchRect | null) => void;
  onFly: () => void; onOpenNest: () => void;
}) {
  const { t } = useI18n();
  const styles = useStyles();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { confirm } = useDialog();
  const { nest, refresh } = useNest(chatId);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [reveal, setReveal] = useState(false);

  const active = pigeon?.status === 'active' ? pigeon : null;
  const pending = pigeon?.pending ?? null;
  const name = active?.name ?? t('avatar.pigeon');
  const progress = nest?.progress ?? null;
  // Asks again when the landing is late.
  useAway(nest, refresh);
  const until = active ? progress?.awayUntil ?? null : null;
  useEffect(() => onAway(until), [until, onAway]);

  // The one who asked learns it here: the pigeon was not in the chat a moment ago.
  const before = useRef(active ? name : pending?.requestedByMe ? '' : null);
  useEffect(() => {
    if (active && before.current === '') setReveal(true);
    before.current = active ? name : pending?.requestedByMe ? '' : null;
  }, [active, name, pending?.requestedByMe]);
  useEffect(() => {
    if (!active) onPerch(null);
  }, [active, onPerch]);

  const act = async (id: string, call: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(id);
    try {
      await call();
      if (done) showToast(done, { tone: 'success' });
      if (id === 'accept') setReveal(true);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const decline = async () => {
    if (await confirm({ title: t('chat.pigeon.declineTitle', { name: pending?.candidate.name ?? '' }), confirmLabel: t('home.decline') })) {
      await act('decline', () => nestActions.decline(chatId));
    }
  };

  const onRoof = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    onPerch({ x, y, width, height });
  };

  return (
    <>
      {pending ? (
        <View style={[styles.bar, styles.asking]} testID="pigeon-request">
          <PipPoster pose={pending.requestedByMe ? 'sleep' : 'happy'} size={50} style={pending.candidate.style} stage={pending.candidate.stage} />
          <View style={styles.words}>
            <Txt variant="label" color="textStrong" numberOfLines={1}>{`${pending.candidate.name} · ${t(`pigeon.personality.${pending.candidate.personality}`)}`}</Txt>
            <Txt variant="caption" color="muted" numberOfLines={2}>
              {pending.requestedByMe ? t('pigeon.pendingWaiting', { username: partnerName }) : t(pending.replacesActive ? 'pigeon.pendingSwapWants' : 'pigeon.pendingWants', { username: partnerName })}
            </Txt>
          </View>
          {pending.requestedByMe ? (
            <Button title={t('common.cancel')} size="sm" variant="ghost" loading={busy === 'cancel'} onPress={() => void act('cancel', () => nestActions.cancel(chatId))} />
          ) : (
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <Button title={t('home.decline')} size="sm" variant="ghost" disabled={busy !== null} onPress={() => void decline()} style={{ paddingHorizontal: 8 }} />
              <Button title={t('home.accept')} size="sm" variant="pink" loading={busy === 'accept'} onPress={() => void act('accept', () => nestActions.accept(chatId))} />
            </View>
          )}
        </View>
      ) : null}

      {!active && !pending ? (
        <View style={styles.bar} testID="pigeon-adopt">
          <Image source={DOVECOTE} style={styles.house} resizeMode="contain" />
          <View style={styles.words}>
            <Txt variant="label" color="textStrong">{t('pigeon.adoptShort')}</Txt>
            <Txt variant="caption" numberOfLines={1}>{t('chat.pigeon.empty')}</Txt>
          </View>
          <Button title={t('chat.pigeon.meet')} size="sm" variant="pink" onPress={() => setPicking(true)} />
        </View>
      ) : null}

      {active ? (
        <View style={styles.bar} testID="pigeon-strip">
          <View onLayout={onRoof}>
            <Press onPress={onFly} accessibilityLabel={t('pigeon.fly')} hitSlop={6}>
              <Image source={DOVECOTE} style={styles.house} resizeMode="contain" />
            </Press>
          </View>
          <Press onPress={onOpenNest} style={styles.words} accessibilityLabel={t('pigeon.nestTitle', { name })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Txt variant="label" color="textStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>
              {progress ? <Badge label={t('chat.pigeon.level', { level: progress.level })} tone="pink" /> : null}
            </View>
            {away ? <Txt variant="caption" color="primary" numberOfLines={1}>{away}</Txt>
              : <View style={{ maxWidth: 260 }}><HungerBar hunger={active.hunger} /></View>}
          </Press>
          <Round
            emoji="🤲" label={t('chat.pigeon.pet', { name })} dim={progress?.canPet === false || away !== null} busy={busy === 'pet'}
            onPress={() => void act('pet', () => nestActions.pet(chatId), t('chat.pigeon.petted', { name }))}
          />
          <Round
            emoji="🌽" label={t('pigeon.feed', { name })} dim={active.hunger < 5 || away !== null} busy={busy === 'feed'}
            onPress={() => void act('feed', () => nestActions.feed(chatId), t('pigeon.fed', { name }))}
          />
        </View>
      ) : null}

      <DovecoteSheet
        visible={picking} mode="adopt" busy={busy === 'request'} onClose={() => setPicking(false)}
        onPick={(poolId) => {
          setPicking(false);
          // No toast: the strip says that we are waiting, for exactly as long as it is true.
          void act('request', () => nestActions.adopt(chatId, poolId));
        }}
      />
      <PersonalityReveal visible={reveal} pigeon={active} onClose={() => setReveal(false)} />
    </>
  );
}

function Round({ emoji, label, dim, busy, onPress }: { emoji: string; label: string; dim: boolean; busy: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Press onPress={onPress} effect="scale" feedback="tap" disabled={busy || dim} accessibilityLabel={label} accessibilityState={{ disabled: dim, busy }} style={[styles.round, dim || busy ? { opacity: 0.45 } : null]}>
      <Txt style={{ fontSize: 20, lineHeight: 26 }} allowFontScaling={false}>{emoji}</Txt>
    </Press>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 58, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: colors.surface,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  asking: { backgroundColor: colors.pinkSoft, borderBottomColor: colors.pinkSoft },
  house: { width: 46, height: 46 },
  words: { flex: 1, minWidth: 0, gap: 3, minHeight: 44, justifyContent: 'center' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface3 },
}));
