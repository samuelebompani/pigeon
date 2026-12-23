import React, { useCallback, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import type { VoiceNote as VoiceNoteData } from '@pigeon/shared';
import { API_URL } from '../config';
import { formatDuration } from '../format';
import { useI18n } from '../i18n';
import { colors, fonts } from '../theme';

const BAR_COUNT = 20;

// Only one voice note plays at a time across the whole app.
let activeVoice: { pause(): void } | null = null;

/** Deterministic pseudo-waveform so a note always looks the same. */
function barHeights(seed: number): number[] {
  return Array.from({ length: BAR_COUNT }, (_, index) => {
    const n = Math.abs(Math.sin((seed + 1) * (index + 3) * 12.9898)) * 0.5 + 0.5;
    return 5 + Math.round(n * 15);
  });
}

/** Inline voice message: play/pause, progress bars and remaining time. */
export function VoiceNote({ voice, isMine }: { voice: VoiceNoteData; isMine: boolean }) {
  const { t } = useI18n();
  // Lazy: the player is created empty and only loads audio when first played.
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const heights = useRef(barHeights(voice.mediaId)).current;

  const total = voice.durationMs > 0 ? voice.durationMs / 1000 : status.duration || 0;
  const position = Math.min(status.currentTime ?? 0, total || Infinity);
  const progress = total > 0 ? position / total : 0;

  const toggle = useCallback(() => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (activeVoice && activeVoice !== player) activeVoice.pause();
    activeVoice = player;
    if (!status.isLoaded) player.replace({ uri: `${API_URL}${voice.url}` });
    if (total > 0 && position >= total - 0.15) player.seekTo(0);
    player.play();
  }, [player, position, status.isLoaded, status.playing, total, voice.url]);

  const label = status.playing || position > 0 ? formatDuration((total - position) * 1000) : formatDuration(total * 1000);
  const foreground = isMine ? colors.white : colors.primaryDeep;

  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={t('chat.voicePlay')}
      style={styles.row}
    >
      <View style={[styles.playBtn, isMine ? styles.playBtnMine : null]}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={15} color={foreground} />
      </View>
      <View style={styles.bars}>
        {heights.map((height, index) => (
          <View
            key={index}
            style={[
              styles.bar,
              { height },
              { backgroundColor: isMine ? 'rgba(255,255,255,0.55)' : colors.primarySoft },
              index / BAR_COUNT <= progress
                ? { backgroundColor: isMine ? colors.white : colors.primary }
                : null,
            ]}
          />
        ))}
      </View>
      <Text style={[styles.time, isMine ? styles.timeMine : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, minWidth: 190, paddingVertical: 2 },
  playBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  playBtnMine: { backgroundColor: 'rgba(255,255,255,0.22)' },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 22 },
  bar: { width: 2.5, borderRadius: 2 },
  time: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.muted, minWidth: 30, textAlign: 'right' },
  timeMine: { color: 'rgba(255,255,255,0.85)' },
});
