import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { colors, fonts, radius, shadow } from '../theme';
import { useI18n } from '../i18n';
import { useToast } from '../toast';
import { formatDuration } from '../format';
import { Pip } from './Pip';

const MAX_VOICE_MS = 5 * 60_000;

type Props = {
  disabled?: boolean;
  placeholder: string;
  sendAccessibilityLabel: string;
  onSend: (text: string) => Promise<boolean>;
  onTyping: () => void;
  onOpenStickers?: () => void;
  /** Records a voice note; returns true when it was sent. Enables the mic button. */
  onSendVoice?: (uri: string, durationMs: number) => Promise<boolean>;
  banner?: { label: string; text: string; onCancel: () => void } | null;
  /** Starting text (used to prefill the composer while editing). */
  initialText?: string;
};

export function Composer({
  disabled,
  placeholder,
  sendAccessibilityLabel,
  onSend,
  onTyping,
  onOpenStickers,
  onSendVoice,
  banner,
  initialText,
}: Props) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [text, setText] = useState(initialText ?? '');
  const [inputHeight, setInputHeight] = useState(42);
  const [sending, setSending] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const startedAt = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || disabled || sending) return;
    setSending(true);
    try {
      const ok = await onSend(trimmed);
      if (ok) {
        setText('');
        setInputHeight(42);
      }
    } finally {
      setSending(false);
    }
  };

  const finishRecording = useCallback(
    async (send: boolean) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      const durationMs = elapsedRef.current;
      try {
        await recorder.stop();
        const uri = recorder.uri;
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (send && uri && durationMs >= 500 && onSendVoice) {
          setVoiceBusy(true);
          await onSendVoice(uri, durationMs);
          setVoiceBusy(false);
        }
      } catch {
        setVoiceBusy(false);
        showToast(t('chat.voiceFailed'), { tone: 'error' });
      }
    },
    [onSendVoice, recorder, showToast, t],
  );

  const startRecording = async () => {
    if (recording || voiceBusy || disabled || !onSendVoice) return;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        showToast(t('chat.voicePermission'), { tone: 'error' });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => undefined);
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      elapsedRef.current = 0;
      setElapsed(0);
      setRecording(true);
      timerRef.current = setInterval(() => {
        const ms = Date.now() - startedAt.current;
        elapsedRef.current = ms;
        setElapsed(ms);
        if (ms >= MAX_VOICE_MS) void finishRecording(true);
      }, 200);
    } catch {
      showToast(t('chat.voiceFailed'), { tone: 'error' });
    }
  };

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  const canSend = !disabled && text.trim().length > 0 && !sending;
  const showMic = Boolean(onSendVoice) && text.trim().length === 0 && !disabled;

  return (
    <View style={styles.wrap}>
      {banner ? (
        <View style={styles.banner}>
          <View style={styles.bannerBar} />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerLabel}>{banner.label}</Text>
            <Text style={styles.bannerText} numberOfLines={1}>
              {banner.text}
            </Text>
          </View>
          <Pressable onPress={banner.onCancel} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={18} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}

      {recording || voiceBusy ? (
        <View style={styles.row}>
          <View style={styles.recordingPanel}>
            <View style={styles.recordingDot} />
            <Text style={styles.recordingTime}>{formatDuration(elapsed)}</Text>
            <Text style={styles.recordingHint} numberOfLines={1}>
              {t('chat.voiceRecording')}
            </Text>
            {voiceBusy ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <View style={styles.recordingActions}>
                <Pressable
                  onPress={() => void finishRecording(false)}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.cancel')}
                  hitSlop={8}
                  style={styles.recordingCancel}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.red} />
                </Pressable>
                <Pressable
                  onPress={() => void finishRecording(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t('chat.voiceSend')}
                  hitSlop={8}
                  style={styles.sendBtn}
                >
                  <Ionicons name="arrow-up" size={20} color={colors.white} />
                </Pressable>
              </View>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          {onOpenStickers && !disabled ? (
            <Pressable
              onPress={onOpenStickers}
              style={styles.stickerBtn}
              accessibilityRole="button"
              accessibilityLabel={t('chat.stickers')}
              hitSlop={8}
            >
              <Pip animation="happy" size={38} />
            </Pressable>
          ) : null}

          <View style={styles.inputWrap}>
            <TextInput
              value={text}
              onChangeText={(value) => {
                setText(value);
                if (value.length > 0) onTyping();
              }}
              placeholder={placeholder}
              placeholderTextColor={colors.faint}
              editable={!disabled}
              multiline
              maxLength={1000}
              style={[styles.input, { height: inputHeight }, disabled ? styles.inputDisabled : null]}
              onChange={(event) => {
                if (Platform.OS !== 'web') return;
                const target = (event.nativeEvent as unknown as { target?: HTMLTextAreaElement }).target;
                if (!target) return;
                target.style.height = 'auto';
                const next = Math.max(42, Math.min(120, target.scrollHeight));
                target.style.height = `${next}px`;
                setInputHeight(next);
              }}
              onContentSizeChange={(event) => {
                if (Platform.OS === 'web') return;
                const next = Math.max(42, Math.min(120, event.nativeEvent.contentSize.height + 4));
                setInputHeight(next);
              }}
              onKeyPress={(event) => {
                if (Platform.OS !== 'web') return;
                const ne = event.nativeEvent as unknown as { key?: string; shiftKey?: boolean };
                const shift = ne.shiftKey ?? (event as unknown as { shiftKey?: boolean }).shiftKey;
                if (ne.key === 'Enter' && !shift) {
                  event.preventDefault();
                  void submit();
                }
              }}
              onSubmitEditing={() => {
                if (Platform.OS !== 'web') void submit();
              }}
              blurOnSubmit={false}
              returnKeyType="default"
              accessibilityLabel={placeholder}
            />
          </View>

          {showMic ? (
            <Pressable
              onPress={() => void startRecording()}
              accessibilityRole="button"
              accessibilityLabel={t('chat.voiceStart')}
              style={styles.sendBtn}
            >
              <Ionicons name="mic" size={20} color={colors.white} />
            </Pressable>
          ) : (
            <Pressable
              onPress={submit}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={sendAccessibilityLabel}
              style={[styles.sendBtn, { opacity: canSend ? 1 : 0.4 }]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="arrow-up" size={20} color={colors.white} />
              )}
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bannerBar: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.primary },
  bannerLabel: { fontFamily: fonts.semibold, fontSize: 12, color: colors.primaryDeep },
  bannerText: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  stickerBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  inputWrap: {
    flex: 1,
    backgroundColor: colors.surface2,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 16,
    justifyContent: 'center',
    minHeight: 44,
  },
  input: {
    fontFamily: fonts.regular,
    fontSize: Platform.OS === 'web' ? 16 : 15,
    lineHeight: 20,
    color: colors.textStrong,
    paddingTop: 9,
    paddingBottom: 9,
  },
  inputDisabled: { color: colors.faint },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.sm,
  },
  recordingPanel: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface2,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: `${colors.red}55`,
    paddingHorizontal: 14,
  },
  recordingDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.red },
  recordingTime: { fontFamily: fonts.mono, fontSize: 12.5, color: colors.textStrong },
  recordingHint: { flex: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted },
  recordingActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recordingCancel: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.redSoft,
  },
});
