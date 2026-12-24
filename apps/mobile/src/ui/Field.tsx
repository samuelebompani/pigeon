import React, { useRef, useState } from 'react';
import { Keyboard, Platform, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../i18n';
import { fonts, makeStyles, useTheme } from '../theme';
import { IconButton, type IconName } from './Button';
import { useKeyboardScrollToInput } from './KeyboardArea';

export type FieldProps = TextInputProps & {
  label?: string;
  hint?: string;
  error?: string | null;
  icon?: IconName;
  right?: React.ReactNode;
  /** Shows "12/60" once the text gets close to maxLength. */
  counter?: boolean;
};

/** Labelled text field. Password fields get a show/hide button by themselves. */
export function Field({
  label, hint, error, icon, right, counter, style, multiline, onFocus, onBlur, secureTextEntry, ...rest
}: FieldProps) {
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const inputRef = useRef<TextInputInstance>(null);
  const scrollToInput = useKeyboardScrollToInput();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const length = rest.value?.length ?? 0;
  const showCounter = counter && rest.maxLength !== undefined && length > rest.maxLength * 0.7;
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.row, multiline ? styles.rowMultiline : null, focused ? styles.focused : null, error ? styles.invalid : null,
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.muted} style={{ marginRight: 10 }} /> : null}
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.faint}
          selectionColor={colors.primary}
          cursorColor={colors.primary}
          keyboardAppearance={scheme}
          accessibilityLabel={label}
          multiline={multiline}
          secureTextEntry={secureTextEntry && !revealed}
          {...rest}
          style={[styles.input, multiline ? styles.multiline : null, style]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
            // With the keyboard already open its "show" event will not come again.
            if (Platform.OS !== 'web' && Keyboard.isVisible()) scrollToInput?.(inputRef.current);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
        {secureTextEntry ? (
          <IconButton
            icon={revealed ? 'eye-off-outline' : 'eye-outline'}
            label={t(revealed ? 'common.hidePassword' : 'common.showPassword')}
            size={36}
            iconSize={19}
            onPress={() => setRevealed((value) => !value)}
          />
        ) : null}
        {right}
      </View>
      {error || hint || showCounter ? (
        <View style={styles.footer}>
          <Text style={error ? styles.error : styles.hint} accessibilityLiveRegion={error ? 'polite' : 'none'}>{error || hint || ''}</Text>
          {showCounter ? <Text style={styles.hint}>{`${length}/${rest.maxLength}`}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Rounded search box with a clear button. */
export function SearchField({ value, onChangeText, placeholder, style, ...rest }: TextInputProps & { value: string; onChangeText: (text: string) => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.search}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        selectionColor={colors.primary}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        {...rest}
        style={[styles.input, { paddingVertical: 8 }, style]}
      />
      {value ? (
        <IconButton icon="close-circle" label={t('common.clear')} size={32} iconSize={18} onPress={() => onChangeText('')} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  wrap: { gap: 6 },
  label: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text, letterSpacing: 0.1 },
  row: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface2, borderWidth: 1.5,
    borderColor: colors.border, borderRadius: radius.md, paddingLeft: 15, paddingRight: 8, minHeight: 50,
  },
  rowMultiline: { alignItems: 'flex-start', paddingVertical: 8, minHeight: 100 },
  focused: { borderColor: colors.focus, backgroundColor: colors.surface },
  invalid: { borderColor: colors.red },
  input: {
    flex: 1, minWidth: 0, fontFamily: fonts.regular, color: colors.textStrong, paddingVertical: 11,
    // Below 16px iOS Safari zooms the page when the field gets the focus.
    fontSize: 16,
    // The whole field shows the focus; browsers would draw a second box inside it.
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as never } : null),
  },
  multiline: { textAlignVertical: 'top', minHeight: 78, paddingVertical: 4 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  hint: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, lineHeight: 17, flexShrink: 1 },
  error: { fontFamily: fonts.medium, fontSize: 12, color: colors.red, lineHeight: 17, flexShrink: 1 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 44, borderRadius: radius.full,
    backgroundColor: colors.surface3, paddingLeft: 14, paddingRight: 6,
  },
}));
