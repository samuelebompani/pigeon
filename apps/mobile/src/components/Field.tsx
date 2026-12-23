import React, { useRef } from 'react';
import {
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { colors, fonts, radius } from '../theme';
import { useKeyboardScrollToInput } from './KeyboardScrollView';

type FieldProps = TextInputProps & {
  label?: string;
  hint?: string;
  error?: string | null;
  right?: React.ReactNode;
};

export function Field({ label, hint, error, right, style, multiline, onFocus, ...rest }: FieldProps) {
  const inputRef = useRef<TextInputInstance>(null);
  const scrollToInput = useKeyboardScrollToInput();
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={[styles.inputRow, multiline ? styles.inputRowMultiline : null, error ? styles.inputError : null]}>
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.faint}
          style={[styles.input, multiline ? styles.multiline : null, style]}
          multiline={multiline}
          {...rest}
          onFocus={(event) => {
            onFocus?.(event);
            // If the keyboard is already open, keyboardWillShow/DidShow won't fire again.
            if (Keyboard.isVisible()) scrollToInput?.(inputRef.current);
          }}
        />
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontFamily: fonts.semibold, fontSize: 13, color: colors.textStrong },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: 46,
  },
  inputRowMultiline: { alignItems: 'flex-start', paddingVertical: 8, minHeight: 90 },
  inputError: { borderColor: colors.red },
  input: {
    flex: 1,
    fontFamily: fonts.regular,
    // 16px on web stops iOS Safari from auto-zooming the page when a field gets focus.
    fontSize: Platform.OS === 'web' ? 16 : 15,
    color: colors.textStrong,
    paddingVertical: 10,
  },
  multiline: { textAlignVertical: 'top', minHeight: 72, paddingVertical: 4 },
  right: { marginLeft: 8 },
  hint: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  error: { fontFamily: fonts.medium, fontSize: 12, color: colors.red },
});
