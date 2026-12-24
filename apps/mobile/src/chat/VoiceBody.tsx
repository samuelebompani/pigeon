import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { VoiceNote } from '@pigeon/shared';
import { seekPlayback, setPlaybackRate, togglePlayback, usePlayback } from '../audio';
import { mediaUrl, type ChatMessage } from '../data';
import { formatDuration } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { fonts, useTheme } from '../theme';
import { Press, useToast } from '../ui';
import { UploadRing } from './MediaBody';
import { useRoom } from './room';
import { waveform } from './rows';

const BARS = 34;
const RATES = [1, 1.5, 2];

/** Voice note: play, tap or drag on the wave to move, and three speeds. */
export function VoiceBody({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const voice = message.voice as VoiceNote;
  const { colors } = useTheme();
  const { t, locale } = useI18n();
  const { actions } = useRoom();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const id = `voice-${voice.mediaId}`;
  const { id: current, playing, position, duration, rate } = usePlayback(id);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const wave = useRef<React.ComponentRef<typeof View>>(null);
  const heights = useMemo(() => waveform(voice.mediaId, BARS), [voice.mediaId]);
  const total = voice.durationMs > 0 ? voice.durationMs / 1000 : duration;
  const progress = drag ?? (total > 0 ? Math.min(1, position / total) : 0);
  const active = current === id;

  const fail = (err: unknown) => showToast(errorText(err), { tone: 'error' });
  const broken = () => showToast(t('error.audio.failed'), { tone: 'error' });
  const toggle = () => void togglePlayback(id, mediaUrl(voice.url) ?? '', voice.durationMs, broken).catch(fail);
  const at = (event: GestureResponderEvent) => Math.max(0, Math.min(1, event.nativeEvent.locationX / Math.max(1, width)));
  const seek = (to: number) => {
    setDrag(null);
    if (active) void seekPlayback(id, to * total).catch(fail);
    else void togglePlayback(id, mediaUrl(voice.url) ?? '', voice.durationMs, broken).then(() => seekPlayback(id, to * total)).catch(fail);
  };

  const strong = mine ? colors.onBubbleMine : colors.primary;
  const weak = mine ? 'rgba(255,255,255,0.4)' : colors.borderStrong;
  return (
    <View style={styles.row}>
      {message.pending ? <UploadRing message={message} size={44} /> : (
        <Press
          onPress={toggle}
          onLongPress={() => actions.openMenu(message, null)}
          accessibilityLabel={t(playing ? 'chat.voicePause' : 'chat.voicePlay')}
          style={[styles.play, { backgroundColor: mine ? 'rgba(255,255,255,0.2)' : colors.primarySoft }]}
        >
          <Ionicons name={playing ? 'pause' : 'play'} size={21} color={mine ? colors.onBubbleMine : colors.primaryDeep} style={playing ? null : { marginLeft: 2 }} />
        </Press>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <View
          ref={wave}
          style={styles.wave}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => !message.pending}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => setDrag(at(e))}
          onResponderMove={(e) => setDrag(at(e))}
          onResponderRelease={(e) => seek(at(e))}
          onResponderTerminate={() => setDrag(null)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('chat.voicePosition')}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => seek(Math.max(0, Math.min(1, progress + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))}
        >
          {/* The bars let the touch through: its position is then measured on the whole wave. */}
          <View style={styles.bars} pointerEvents="none">
            {heights.map((h, i) => (
              <View key={i} style={{ flex: 1, height: 4 + h * 22, borderRadius: 2, backgroundColor: (i + 0.5) / BARS <= progress ? strong : weak }} />
            ))}
          </View>
        </View>
        <Text style={[styles.time, { color: mine ? colors.onBubbleMineMuted : colors.muted }]}>
          {formatDuration((active && (playing || position > 0) ? position : total) * 1000)}
        </Text>
      </View>
      {active ? (
        <Press
          onPress={() => setPlaybackRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}
          feedback="select"
          hitSlop={10}
          accessibilityLabel={t('chat.voiceSpeed', { rate })}
          style={[styles.rate, { backgroundColor: mine ? 'rgba(255,255,255,0.2)' : colors.primarySoft }]}
        >
          <Text style={[styles.rateText, { color: mine ? colors.onBubbleMine : colors.primaryDeep }]}>{`${locale === 'it' ? String(rate).replace('.', ',') : rate}×`}</Text>
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 250, maxWidth: '100%', paddingTop: 2 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  wave: { height: 32, justifyContent: 'center' },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 28 },
  time: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14 },
  rate: { minWidth: 36, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  rateText: { fontFamily: fonts.bold, fontSize: 12 },
});
