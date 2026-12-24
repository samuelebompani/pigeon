import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import type { RecordingOptions } from 'expo-audio';
import { stopPlayback } from '../audio';
import { formatDuration } from '../format';
import { useI18n } from '../i18n';
import { onAppVisible } from '../lifecycle';
import { getAudio } from '../native-modules';
import { fonts, makeStyles, useTheme } from '../theme';
import { useToast } from '../toast';
import { IconButton } from './Button';
import { Txt } from './Txt';

type AudioModule = typeof import('expo-audio');

export const MAX_VOICE_MS = 5 * 60_000;
const MIN_VOICE_MS = 500;
const BARS = 28;

export type VoiceRecording = { uri: string; durationMs: number };

/**
 * Asks for the microphone. True when recording can start: then render <VoiceRecorder>. Says why when it cannot.
 */
export function useVoicePermission(): () => Promise<boolean> {
  const { t } = useI18n();
  const { showToast } = useToast();
  return useCallback(async () => {
    const Audio = getAudio();
    if (!Audio) {
      showToast(t('error.audio.unavailable'), { tone: 'error' });
      return false;
    }
    try {
      if ((await Audio.requestRecordingPermissionsAsync()).granted) return true;
      showToast(t('chat.voicePermission'), { tone: 'error' });
    } catch {
      showToast(t('chat.voiceFailed'), { tone: 'error' });
    }
    return false;
  }, [showToast, t]);
}

type Props = {
  /** Called once with the recording, or null when cancelled, too short or failed. Unmount this component then. */
  onDone: (recording: VoiceRecording | null) => void;
  /** While a finger holds the microphone button: no buttons here, `hint` says how to cancel. */
  held?: boolean;
  hint?: string;
  ref?: React.Ref<VoiceRecorderHandle>;
};
/** For hold-to-talk: ends the recording from outside. */
export type VoiceRecorderHandle = { finish: (keep: boolean) => void };

/**
 * Recording bar, shown in place of the text input. The native recorder exists only while this is mounted, so
 * nothing holds the microphone, or a dead native object, once it is gone.
 */
export function VoiceRecorder(props: Props) {
  const Audio = getAudio();
  return Audio ? <Recorder Audio={Audio} {...props} /> : null;
}

function Recorder({ Audio, onDone, held, hint, ref }: Props & { Audio: AudioModule }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { showToast } = useToast();
  const [options] = useState<RecordingOptions>(() => ({ ...Audio.RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }));
  const recorder = Audio.useAudioRecorder(options);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [started, setStarted] = useState(false);
  const startedAt = useRef(0);
  const finished = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopping = useRef<Promise<number> | null>(null);
  const callbacks = useRef({ onDone, showToast, t });
  callbacks.current = { onDone, showToast, t };

  /** Ends the recording without sending it: the bar stays, with send and delete. */
  const stop = useCallback(() => {
    stopping.current ??= (async () => {
      if (!startedAt.current) return 0;
      const durationMs = Date.now() - startedAt.current;
      if (timer.current) clearInterval(timer.current);
      // Android answers with a status, which the types leave out. Without `url` the file could not be closed properly,
      // although recorder.uri still points to it.
      const status = (await recorder.stop()) as unknown as { url?: string } | undefined;
      if (Platform.OS === 'android' && status && !status.url) throw new Error('recording lost');
      return durationMs;
    })();
    return stopping.current;
  }, [recorder]);

  const finish = useCallback(async (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    let result: VoiceRecording | null = null;
    try {
      const durationMs = await stop();
      if (keep && recorder.uri && durationMs >= MIN_VOICE_MS) {
        result = { uri: recorder.uri, durationMs: Math.min(durationMs, MAX_VOICE_MS) };
      }
    } catch {
      if (keep) callbacks.current.showToast(callbacks.current.t('chat.voiceFailed'), { tone: 'error' });
    }
    await Audio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    callbacks.current.onDone(result);
  }, [Audio, recorder, stop]);

  useImperativeHandle(ref, () => ({ finish: (keep) => void finish(keep) }), [finish]);

  useEffect(() => {
    let active = true;
    stopPlayback();
    (async () => {
      try {
        await Audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!active || finished.current) return;
        recorder.record();
        startedAt.current = Date.now();
        setStarted(true);
        timer.current = setInterval(() => {
          const ms = Date.now() - startedAt.current;
          setElapsed(ms);
          try {
            // -60 dB is a quiet room, 0 the loudest.
            const level = Math.max(0.08, Math.min(1, ((recorder.getStatus().metering ?? -60) + 60) / 60));
            setLevels((previous) => [...previous.slice(1 - BARS), level]);
          } catch {
            // no meter on this device: the clock is enough
          }
          // Never sent by itself: at the limit it waits for the person to decide.
          if (ms >= MAX_VOICE_MS) stop().catch(() => undefined);
        }, 120);
      } catch {
        if (!active || finished.current) return;
        finished.current = true;
        callbacks.current.showToast(callbacks.current.t('chat.voiceFailed'), { tone: 'error' });
        callbacks.current.onDone(null);
      }
    })();
    return () => {
      active = false;
      if (timer.current) clearInterval(timer.current);
      // Left the chat while recording: the hook releases the recorder, only the audio mode is left to restore.
      if (!finished.current) {
        finished.current = true;
        Audio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
      }
    };
  }, [Audio, recorder, stop]);

  // Phones cut the microphone of an app in the background: keep what was said so far, without sending it.
  useEffect(() => (Platform.OS === 'web' ? undefined : onAppVisible((visible) => {
    if (!visible) stop().catch(() => undefined);
  })), [stop]);

  return (
    <View style={styles.bar}>
      {held ? <View style={{ width: 6 }} /> : (
        <IconButton icon="trash-outline" label={t('common.cancel')} tone="danger" size={36} iconSize={18} onPress={() => void finish(false)} />
      )}
      <View style={styles.dot} />
      <Txt style={styles.time} accessibilityLabel={t('chat.voiceRecording')}>{formatDuration(elapsed)}</Txt>
      {held && hint ? <Txt variant="caption" color="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{hint}</Txt> : null}
      <View style={styles.levels} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {levels.map((level, i) => <View key={i} style={[styles.level, { height: 4 + level * 24 }]} />)}
      </View>
      {held ? null : started
        ? <IconButton icon="arrow-up" label={t('chat.voiceSend')} tone="primary" iconSize={20} onPress={() => void finish(true)} />
        : <ActivityIndicator color={colors.primary} style={{ width: 44 }} />}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 5,
    borderRadius: 26, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface2,
  },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.red },
  time: { fontFamily: fonts.mono, fontSize: 13 },
  levels: { flex: 1, height: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, overflow: 'hidden' },
  level: { width: 3, borderRadius: 2, backgroundColor: colors.primary },
}));
