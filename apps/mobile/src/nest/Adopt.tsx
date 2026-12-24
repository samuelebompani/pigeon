// Before there is a pigeon, and while a proposal waits: empty nest, dovecote, requests, first meeting.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg from 'react-native-svg';
import { behaviourProfile, type DovecotePigeon, type PigeonAnimation, type PigeonState } from '@pigeon/shared';
import { ART, C, E, P } from '../art/kit';
import { PigeonIcon } from '../art/icons';
import { Pip } from '../components/Pip';
import { PipPoster } from '../components/PipPoster';
import { nest as nestActions } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { makeStyles, useTheme } from '../theme';
import { Button, EmptyState, Press, Sheet, SkeletonRows, Txt } from '../ui';
import { NATIVE_DRIVER, useReducedMotion } from '../ui/hooks';
import { Backdrop } from './Backdrop';
import { Fx, type FxHandle } from './Fx';
import { useDayPart } from './NestScene';
import { PartArt } from './PartArt';
import { Sky } from './Sky';

/** A nest of twigs, with two eggs waiting for somebody or, without them, just left for a while. */
export function EmptyNest({ size = 150, eggs = true }: { size?: number; eggs?: boolean }) {
  return (
    <Svg width={size} height={size * 0.6} viewBox="0 0 150 90">
      <E x={75} y={84} rx={60} ry={5} f={ART.ink} o={0.14} />
      {eggs ? (
        <>
          <E x={62} y={40} rx={15} ry={19} f="#FFF7EC" s={ART.ink} w={2.4} />
          <E x={89} y={42} rx={14} ry={18} f="#DCEFFB" s={ART.ink} w={2.4} />
          <C x={57} y={36} r={2} f="#E3CDB0" /><C x={66} y={44} r={1.7} f="#E3CDB0" /><C x={92} y={37} r={2} f="#A9CBE4" />
        </>
      ) : <E x={75} y={48} rx={62} ry={9} f={ART.woodDark} s={ART.ink} w={2.6} />}
      <P d="M12 46C28 58 122 58 138 46C140 68 118 84 75 84C32 84 10 68 12 46Z" f={ART.wood} s={ART.ink} w={2.6} />
      <P d="M18 58C50 70 100 70 132 57M24 68C54 78 98 78 126 67M36 54L58 80M62 58L46 78M84 59L104 80M112 55L90 81M10 45L2 38M140 45L149 40M26 52L14 58" s={ART.woodDark} w={2.4} />
      <P d="M70 58C80 62 92 62 102 58" s="#E9B987" w={2.4} />
    </Svg>
  );
}

export function AdoptScene({ width, height, candidates, onOpen }: { width: number; height: number; candidates: DovecotePigeon[]; onOpen: () => void }) {
  const part = useDayPart();
  const { t } = useI18n();
  const night = part === 'night';
  const shown = candidates.slice(0, 2);
  const size = Math.min(128, width * 0.32);
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Sky part={part} width={width} height={height} />
      <View style={fill}><Backdrop scenery="rooftop" layer="far" width={width} height={height} night={night} /></View>
      <View style={fill}><Backdrop scenery="rooftop" layer="near" width={width} height={height} night={night} /></View>
      <View style={{ position: 'absolute', left: width / 2 - 80, bottom: height * 0.09 }}><EmptyNest size={160} /></View>
      {shown.map((candidate, i) => (
        <Press key={candidate.id} onPress={onOpen} effect="scale" accessibilityLabel={t('nest.adoptCta')}
          style={{ position: 'absolute', bottom: height * 0.075, [i === 0 ? 'left' : 'right']: Math.max(4, width / 2 - size - 92) }}>
          <Peeking delay={i * 900}><PipPoster pose={i === 0 ? 'idle' : 'coo'} flip={i === 1} style={candidate.style} stage={candidate.stage} size={size} /></Peeking>
        </Press>
      ))}
    </View>
  );
}
const fill = { position: 'absolute', left: 0, top: 0 } as const;

/** Its place while it is out with a postcard. */
export function AwayScene({ width, height, scenery }: { width: number; height: number; scenery: string }) {
  const part = useDayPart();
  const night = part === 'night';
  return (
    <View style={{ width, height, overflow: 'hidden' }} testID="nest-away">
      <Sky part={part} width={width} height={height} />
      <View style={fill}><Backdrop scenery={scenery} layer="far" width={width} height={height} night={night} /></View>
      <View style={fill}><Backdrop scenery={scenery} layer="near" width={width} height={height} night={night} /></View>
      <View style={{ position: 'absolute', left: width / 2 - 95, bottom: height * 0.1 }}><EmptyNest size={190} eggs={false} /></View>
    </View>
  );
}

/** Instead of the games or the composer: it is not here, and this is when it is back. */
export function AwayNotice({ name, back, note, action }: { name: string; back: string; note?: string; action: { title: string; onPress: () => void } }) {
  const { t } = useI18n();
  return <EmptyState art={<EmptyNest size={180} eggs={false} />} title={t('nest.awayTitle', { name })} body={note ? `${back} ${note}` : back} action={action} />;
}

/** A shy little bob. */
function Peeking({ children, delay }: { children: React.ReactNode; delay: number }) {
  const y = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return undefined;
    const step = (toValue: number, duration: number) => Animated.timing(y, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER, isInteraction: false });
    const loop = Animated.loop(Animated.sequence([Animated.delay(1500 + delay), step(-9, 160), step(0, 190), step(-5, 130), step(0, 150)]));
    loop.start();
    return () => loop.stop();
  }, [y, delay, reduced]);
  return <Animated.View style={{ transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

export function AdoptIntro({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const perks = [['postcards', 'nest.adoptPerk1'], ['games', 'nest.adoptPerk2'], ['level', 'nest.adoptPerk3']] as const;
  return (
    <View style={{ gap: 14, alignItems: 'center' }}>
      <Txt variant="hero" center>{t('nest.adoptTitle')}</Txt>
      <Txt color="muted" center style={{ maxWidth: 380 }}>{t('nest.adoptBody')}</Txt>
      <View style={styles.perks}>
        {perks.map(([icon, key]) => (
          <View key={key} style={styles.perk}>
            <PigeonIcon name={icon} size={26} color={colors.primaryDeep} accent={colors.pink} />
            <Txt variant="label" style={{ flex: 1 }}>{t(key)}</Txt>
          </View>
        ))}
      </View>
      <Button title={t('nest.adoptCta')} size="lg" onPress={onOpen} />
    </View>
  );
}

/** Who is in the shared dovecote right now. */
export function Dovecote({ visible, swap, busyId, onClose, onPick }: {
  visible: boolean; swap: boolean; busyId: number | null; onClose: () => void; onPick: (pigeon: DovecotePigeon) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const [pool, setPool] = useState<DovecotePigeon[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    setPool(null);
    setError(null);
    nestActions.dovecote().then(
      ({ pigeons }) => active && setPool(pigeons),
      (err) => active && setError(errorText(err)),
    );
    return () => { active = false; };
  }, [visible, errorText, round]);
  return (
    <Sheet visible={visible} onClose={onClose} title={t(swap ? 'pigeon.dovecoteSwapTitle' : 'pigeon.dovecoteTitle')}>
      <Txt color="muted">{t(swap ? 'pigeon.dovecoteSwapSubtitle' : 'pigeon.dovecoteSubtitle')}</Txt>
      {error ? <EmptyState title={error} action={{ title: t('common.retry'), onPress: () => setRound((n) => n + 1) }} /> : null}
      {!pool && !error ? <SkeletonRows count={4} /> : null}
      {pool?.length === 0 ? <EmptyState art={<EmptyNest size={120} />} title={t('pigeon.dovecoteEmpty')} /> : null}
      {pool?.map((pigeon) => (
        <View key={pigeon.id} style={styles.candidate}>
          <View style={styles.portrait}>
            <PipPoster size={98} style={pigeon.style} stage={pigeon.stage} pose={favouritePose(pigeon)} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={styles.line}>
              <Txt variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>{pigeon.name}</Txt>
              <PartArt part={`food_${pigeon.style.food}`} size={24} />
            </View>
            <Txt variant="label" color="primaryDeep">{`${t(`pigeon.personality.${pigeon.personality}`)} · ${t(`pigeon.stage.${pigeon.stage}`)}`}</Txt>
            <Txt variant="small" numberOfLines={3}>{t(`pigeon.personalityDesc.${pigeon.personality}`)}</Txt>
            <Button title={t('pigeon.dovecoteChoose')} accessibilityLabel={t('pigeon.dovecoteChooseName', { name: pigeon.name })} size="sm" variant="pink"
              loading={busyId === pigeon.id} disabled={busyId !== null} onPress={() => onPick(pigeon)} style={{ alignSelf: 'flex-start', marginTop: 2 }} />
          </View>
        </View>
      ))}
    </Sheet>
  );
}

function favouritePose({ personality, stage }: Pick<DovecotePigeon, 'personality' | 'stage'>): PigeonAnimation {
  return behaviourProfile(personality, stage).idleAnimations.find((a) => a !== 'idle' && a !== 'sad' && a !== 'walk') ?? 'idle';
}

/** An adoption or a swap that waits for an answer. */
export function RequestCard({ pigeon, currentName, who, group, busy, onAccept, onDecline, onCancel }: {
  pigeon: Pick<DovecotePigeon, 'name' | 'personality' | 'stage' | 'style'> & { requestedByMe: boolean };
  /** Name of the pigeon that would leave; null for a first adoption. */
  currentName: string | null;
  who: string; group: boolean; busy: string | null;
  onAccept: () => void; onDecline: () => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const styles = useStyles();
  const { name, requestedByMe: mine } = pigeon;
  const title = currentName
    ? t(mine ? 'nest.askedSwap' : 'nest.wantsSwap', mine ? { old: currentName, name } : { username: who, old: currentName, name })
    : t(mine ? 'nest.asked' : 'nest.wants', mine ? { name } : { username: who, name });
  return (
    <View style={styles.request}>
      <Pip animation={mine ? 'idle' : 'hop'} size={currentName ? 120 : 190} style={pigeon.style} stage={pigeon.stage} priority={currentName ? 0 : 12} />
      <Txt variant="title" center>{title}</Txt>
      <Txt variant="label" color="primaryDeep">{`${t(`pigeon.personality.${pigeon.personality}`)} · ${t(`pigeon.stage.${pigeon.stage}`)}`}</Txt>
      <Txt color="muted" center style={{ maxWidth: 400 }}>
        {currentName ? t('nest.swapNote', { old: currentName })
          : mine ? (group ? t('nest.askedGroup', { name }) : t('nest.askedBody', { username: who, name }))
            : `${t(`pigeon.personalityDesc.${pigeon.personality}`)} ${t('nest.wantsBody', { name })}`}
      </Txt>
      <View style={styles.answers}>
        {mine ? <Button title={t('nest.withdraw')} variant="secondary" loading={busy === 'cancel'} disabled={busy !== null} onPress={onCancel} /> : (
          <>
            <Button title={t('nest.no')} variant="secondary" loading={busy === 'decline'} disabled={busy !== null} onPress={onDecline} />
            <Button title={t('nest.yes')} loading={busy === 'accept'} disabled={busy !== null} onPress={onAccept} />
          </>
        )}
      </View>
    </View>
  );
}

/** The first meeting, right after an adoption. */
export function Reveal({ visible, pigeon, onClose }: { visible: boolean; pigeon: PigeonState | null; onClose: () => void }) {
  const { t } = useI18n();
  const styles = useStyles();
  const fx = useRef<FxHandle>(null);
  const shown = visible && pigeon?.status === 'active';
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => fx.current?.burst({ x: 200, y: 130, kind: 'confetti', count: 30, spread: 46 }), 380);
    return () => clearTimeout(timer);
  }, [shown]);
  const personality = pigeon?.personality ?? 'chaotic';
  return (
    <Sheet visible={shown} onClose={onClose} maxWidth={440} footer={<Button title={t('pigeon.revealCta')} size="lg" fullWidth onPress={onClose} />}>
      {pigeon ? (
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={styles.stage}><Pip animation="happy" size={210} style={pigeon.style} stage={pigeon.stage} priority={30} /></View>
          <Txt variant="hero" center>{t('pigeon.revealTitle', { name: pigeon.name ?? t('avatar.pigeon') })}</Txt>
          <Txt color="muted" center>{t('pigeon.revealSubtitle')}</Txt>
          <View style={styles.answers}>
            {[1, 2, 3].map((i) => (
              <View key={i} style={styles.trait}><Ionicons name="sparkles" size={13} color="#A8325A" /><Txt variant="label" color="onPink">{t(`pigeon.trait.${personality}.${i}`)}</Txt></View>
            ))}
          </View>
          <Txt center style={{ maxWidth: 360 }}>{t(`pigeon.personalityDesc.${personality}`)}</Txt>
          <Fx ref={fx} />
        </View>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  perks: { alignSelf: 'stretch', gap: 8, maxWidth: 420, width: '100%', marginHorizontal: 'auto' },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface2, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11 },
  candidate: { flexDirection: 'row', gap: 14, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  portrait: { width: 104, height: 104, borderRadius: radius.lg, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  request: { backgroundColor: colors.pinkSoft, borderRadius: radius.xl, padding: 18, gap: 8, alignItems: 'center' },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 6 },
  stage: { width: 230, height: 200, borderRadius: 40, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  trait: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.pink, borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 6 },
}));
