import React, { useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useErrorText, useI18n } from '../i18n';
import { fonts, makeStyles, useTheme } from '../theme';
import { BottomInset, haptic, Press, Txt } from '../ui';

const MAX = 1000;

/**
 * Separate from the normal composer because that one saves drafts. Here the text exists only in this component:
 * nothing is written to disk, no typing signal leaves, and the browser's spell checker (which may be online) is off.
 */
export function SecretComposer({ onSend, disabled }: { onSend: (text: string) => Promise<unknown>; disabled?: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = text.trim().length > 0 && !busy && !disabled;
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(text.trim());
      setText('');
      haptic('success');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.bar}>
      {error ? <Txt variant="small" color="red" accessibilityRole="alert">{error}</Txt> : null}
      <View style={styles.row}>
        <TextInput
          value={text} onChangeText={setText} placeholder={t('secret.write')} placeholderTextColor={colors.faint} accessibilityLabel={t('secret.write')}
          multiline maxLength={MAX} editable={!disabled} style={styles.input} selectionColor={colors.violetDeep} keyboardAppearance={scheme}
          autoComplete="off" importantForAutofill="no" spellCheck={Platform.OS !== 'web'} testID="secret-input"
          onKeyPress={(event) => {
            const native = event.nativeEvent as unknown as KeyboardEvent;
            if (Platform.OS !== 'web' || native.key !== 'Enter' || native.shiftKey || native.isComposing) return;
            if (!window.matchMedia('(hover: hover)').matches) return;
            event.preventDefault();
            void send();
          }}
        />
        <Press onPress={() => void send()} disabled={!ready} effect="scale" accessibilityLabel={t('secret.send')} style={[styles.send, ready ? null : { opacity: 0.4 }]} testID="secret-send">
          <Ionicons name="mail" size={21} color="#FFFFFF" />
        </Press>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Txt variant="caption" color="muted" style={{ flexShrink: 1 }}>{t('secret.noDrafts')}</Txt>
        {text.length > MAX * 0.8 ? <Txt variant="caption" color={text.length >= MAX ? 'red' : 'muted'}>{`${text.length}/${MAX}`}</Txt> : null}
      </View>
      <BottomInset min={4} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: { paddingHorizontal: 12, paddingTop: 10, gap: 6, backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1, minHeight: 46, maxHeight: 150, borderRadius: 10, borderWidth: 1, borderColor: colors.woodSoft, backgroundColor: colors.woodPale, color: colors.textStrong,
    fontFamily: fonts.regular, fontSize: 16, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12,
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#B23E57', alignItems: 'center', justifyContent: 'center' },
}));
