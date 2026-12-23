import React, { useState } from 'react';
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
import { colors, fonts, radius } from '../theme';
import { useI18n } from '../i18n';
import { Pip } from './Pip';

type Props = {
  disabled?: boolean;
  placeholder: string;
  sendAccessibilityLabel: string;
  onSend: (text: string) => Promise<boolean>;
  onTyping: () => void;
  onOpenStickers?: () => void;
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
  banner,
  initialText,
}: Props) {
  const { t } = useI18n();
  const [text, setText] = useState(initialText ?? '');
  const [inputHeight, setInputHeight] = useState(42);
  const [sending, setSending] = useState(false);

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

  const canSend = !disabled && text.trim().length > 0 && !sending;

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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  bannerBar: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.primary },
  bannerLabel: { fontFamily: fonts.semibold, fontSize: 12, color: colors.primaryDeep },
  bannerText: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  stickerBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  inputWrap: {
    flex: 1,
    backgroundColor: colors.surface2,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    justifyContent: 'center',
    minHeight: 42,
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
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
