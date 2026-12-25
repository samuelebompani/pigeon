import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { type MessageV2, type Postcard, souvenirName } from '@pigeon/shared';
import { PostcardArt, SouvenirArt } from '../art';
import { PipPoster } from '../components/PipPoster';
import { displayName, type ChatMessage } from '../data';
import { formatTime } from '../format';
import { PostcardFace } from '../postcard/PostcardFace';
import { useI18n } from '../i18n';
import { storage } from '../storage';
import { useTheme } from '../theme';
import { Press, Txt, useReducedMotion } from '../ui';
import { useRoom } from './room';
import { formatLeft } from './rows';

const NATIVE = Platform.OS !== 'web';

/** Now, once a second near the landing and slower before. */
function useNow(active: boolean, until: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      timer = setTimeout(tick, until - Date.now() < 120_000 ? 1000 : 15_000);
    };
    timer = setTimeout(tick, 1000);
    return () => clearTimeout(timer);
  }, [active, until]);
  return now;
}

const OPENED_KEY = 'pigeon.openedCards';
/** Cards already turned on this device: they stay open. */
const opened = new Set<number>();
void storage.get(OPENED_KEY).then((saved) => {
  for (const id of (saved ?? '').split(',')) if (Number(id)) opened.add(Number(id));
}).catch(() => undefined);
function rememberOpened(id: number): void {
  opened.add(id);
  void storage.set(OPENED_KEY, [...opened].slice(-200).join(','));
}

/** Old cards are simply open. A fresh one for me waits face down until I turn it. */
export const isFaceDown = (message: MessageV2, mine: boolean): boolean =>
  !mine && !opened.has(message.id) && Date.now() - Date.parse(message.updatedAt) < 3 * 86400_000;

export function PostcardBody({ message, mine, width }: { message: ChatMessage; mine: boolean; width: number }) {
  const card = message.postcard as Postcard;
  return card.landed ? <Landed message={message} card={card} mine={mine} width={width} /> : <InFlight message={message} card={card} mine={mine} width={width} />;
}

function InFlight({ message, card, mine, width }: { message: ChatMessage; card: Postcard; mine: boolean; width: number }) {
  const { colors, radius, shadow } = useTheme();
  const { t, locale } = useI18n();
  const { pigeonName, pigeonStyle, pigeonStage } = useRoom();
  const from = Date.parse(card.departsAt);
  const to = Date.parse(card.arrivesAt);
  const now = useNow(true, to);
  const left = to - now;
  const progress = message.pending ? 0 : Math.max(0, Math.min(1, (now - from) / Math.max(1, to - from)));
  const track = width - 32 - 46;
  return (
    <View style={[{ width, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface }, shadow.sm]}>
      <View style={{ backgroundColor: colors.decorSky, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 }}>
        <View style={{ height: 58, justifyContent: 'flex-end' }}>
          {/* The dotted route, with the pigeon where it is right now. */}
          <View style={[styles.route, { borderColor: colors.primary }]} />
          <View style={{ position: 'absolute', bottom: 6, left: track * progress }}>
            <PipPoster pose="fly" size={50} style={pigeonStyle} stage={pigeonStage} />
          </View>
          <View style={[styles.stop, { left: -2, backgroundColor: colors.primary }]} />
          <View style={[styles.stop, { right: -2, backgroundColor: colors.pinkStrong }]} />
        </View>
      </View>
      <View style={{ padding: 14, gap: 4 }}>
        <Txt variant="heading">
          {message.pending ? t('chat.postcard.leaving')
            : left > 0 ? t('chat.postcard.flying', { name: pigeonName }) : t('chat.postcard.landing', { name: pigeonName })}
        </Txt>
        <Txt variant="small" testID="postcard-left">
          {left > 0 ? t('chat.postcard.left', { left: formatLeft(left, locale), time: formatTime(card.arrivesAt) }) : t('chat.postcard.almost')}
        </Txt>
        {mine && message.content ? (
          <View style={[styles.own, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
            <Txt variant="caption">{t('chat.postcard.youWrote')}</Txt>
            <Txt style={styles.hand}>{message.content}</Txt>
          </View>
        ) : !mine ? <Txt variant="small">{t('chat.postcard.secret')}</Txt> : null}
      </View>
    </View>
  );
}

function Landed({ message, card, mine, width }: { message: ChatMessage; card: Postcard; mine: boolean; width: number }) {
  const { radius, shadow, colors } = useTheme();
  const { t, locale } = useI18n();
  const { pigeonName, pigeonStyle, actions } = useRoom();
  const reduced = useReducedMotion();
  const fresh = isFaceDown(message, mine);
  const [isOpen, setOpen] = useState(!fresh);
  const flip = useRef(new Animated.Value(fresh ? 0 : 1)).current;
  const open = () => {
    if (isOpen) return;
    rememberOpened(message.id);
    setOpen(true);
    if (reduced) flip.setValue(1);
    else Animated.timing(flip, { toValue: 1, duration: 620, easing: Easing.out(Easing.back(1.4)), useNativeDriver: NATIVE }).start();
  };
  const front = {
    opacity: flip.interpolate({ inputRange: [0, 0.45, 0.55, 1], outputRange: [1, 1, 0, 0], extrapolate: 'clamp' }),
    transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
  };
  const back = {
    opacity: flip.interpolate({ inputRange: [0, 0.45, 0.55, 1], outputRange: [0, 0, 1, 1], extrapolate: 'clamp' }),
    transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['-180deg', '0deg'] }) }],
  };
  const souvenir = card.souvenir;
  return (
    <View style={{ width }}>
      {isOpen ? null : (
        <Animated.View style={front}>
          <Press onPress={open} effect="scale" feedback="success" accessibilityLabel={t('chat.postcard.open')} testID="postcard-open" style={[styles.card, { borderRadius: radius.md, borderColor: '#FFF7EC' }, shadow.md]}>
            <PostcardArt design={card.design} width={width - 12} height={Math.round(width * 0.66)} pigeon={pigeonStyle} />
            <View style={styles.openPill}>
              <Ionicons name="mail-open" size={17} color={colors.onPink} />
              <Txt variant="label" color="onPink">{t('chat.postcard.open')}</Txt>
            </View>
          </Press>
        </Animated.View>
      )}
      {isOpen ? (
        <Animated.View style={fresh ? back : null}>
          <View testID="postcard-text" style={[{ borderRadius: 14 }, shadow.md]}>
            <PostcardFace
              design={card.design} content={message.content} date={card.arrivesAt} width={width} pigeon={pigeonStyle}
              from={mine ? null : message.author ? displayName(message.author) : null}
            />
          </View>
          {souvenir ? (
            <Press onPress={actions.openNest} accessibilityLabel={t('chat.postcard.souvenir', { name: pigeonName, thing: souvenirName(souvenir, locale) })} style={[styles.souvenir, { backgroundColor: colors.surface, borderRadius: radius.md }, shadow.sm]}>
              <SouvenirArt kind={souvenir} size={38} />
              <Txt variant="small" style={{ flex: 1 }}>{t('chat.postcard.souvenir', { name: pigeonName, thing: souvenirName(souvenir, locale) })}</Txt>
            </Press>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  route: { position: 'absolute', left: 4, right: 4, bottom: 6, borderTopWidth: 2, borderStyle: 'dashed', opacity: 0.55 },
  stop: { position: 'absolute', bottom: 2, width: 10, height: 10, borderRadius: 5 },
  own: { marginTop: 6, borderWidth: 1, borderRadius: 12, padding: 10, gap: 2 },
  hand: { fontSize: 15.5, lineHeight: 23, fontStyle: 'italic' },
  card: { borderWidth: 6, overflow: 'hidden' },
  openPill: {
    position: 'absolute', alignSelf: 'center', bottom: 12, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: '#FFC9D6', borderRadius: 18, paddingHorizontal: 15,
  },
  souvenir: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, marginTop: 6, paddingHorizontal: 10, paddingVertical: 6 },
});
