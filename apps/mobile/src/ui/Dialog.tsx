import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, type KeyboardTypeOptions } from 'react-native';
import { haptic } from '../haptics';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { useBackCloses } from './back';
import { closedKeyboard } from './hardware-back';
import { Button } from './Button';
import { Field } from './Field';
import { useWebKeyboardInset } from './hooks';
import { useModalMotion } from './Sheet';
import { Txt } from './Txt';

type Base = {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red button, for things that cannot be undone. */
  danger?: boolean;
  /** Picture above the title, usually a PipPoster. */
  art?: React.ReactNode;
};
type PromptOptions = Base & {
  label?: string; placeholder?: string; initial?: string; maxLength?: number; secure?: boolean; keyboardType?: KeyboardTypeOptions;
};
type Request =
  | { kind: 'alert' | 'confirm'; options: Base; resolve: (value: boolean) => void }
  | { kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void };

export type DialogApi = {
  /** Resolves true when confirmed; false for cancel, back or a tap outside. */
  confirm: (options: Base) => Promise<boolean>;
  alert: (options: Base) => Promise<void>;
  /** Resolves the text, or null when cancelled. */
  prompt: (options: PromptOptions) => Promise<string | null>;
};

const DialogContext = createContext<DialogApi | null>(null);

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<Request[]>([]);
  const last = useRef<Request | null>(null);
  const [text, setText] = useState('');
  const { colors, shadow, radius } = useTheme();
  const { t } = useI18n();
  const webInset = useWebKeyboardInset();
  const current = queue[0] ?? null;
  if (current) last.current = current;
  const { mounted, progress } = useModalMotion(Boolean(current));
  const shown = current ?? last.current; // keeps its text while it fades out

  const push = useCallback((request: Request) => {
    if (request.kind === 'prompt') setText(request.options.initial ?? '');
    setQueue((q) => [...q, request]);
  }, []);
  const api = useMemo<DialogApi>(() => ({
    confirm: (options) => new Promise((resolve) => push({ kind: 'confirm', options, resolve })),
    alert: (options) => new Promise((resolve) => push({ kind: 'alert', options, resolve: () => resolve() })),
    prompt: (options) => new Promise((resolve) => push({ kind: 'prompt', options, resolve })),
  }), [push]);

  const answer = (yes: boolean) => {
    if (!current) return;
    if (current.kind === 'prompt') current.resolve(yes ? text.trim() : null);
    else current.resolve(yes);
    if (yes && current.options.danger) haptic('warning');
    setQueue((q) => q.slice(1));
  };

  useBackCloses(Boolean(current), () => answer(false));

  return (
    <DialogContext.Provider value={api}>
      {children}
      {mounted && shown ? (
        <Modal visible transparent animationType="none" onRequestClose={() => { if (!closedKeyboard()) answer(false); }} statusBarTranslucent navigationBarTranslucent>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
            style={[styles.root, { paddingBottom: webInset + 24 }]}
          >
            <Animated.View
              accessibilityRole="alert"
              accessibilityViewIsModal
              accessibilityLabel={shown.options.title}
              style={[
                styles.card, shadow.lg,
                {
                  backgroundColor: colors.surface, borderRadius: radius.lg, opacity: progress,
                  transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
                },
              ]}
            >
              {shown.options.art ? <View style={{ alignItems: 'center' }}>{shown.options.art}</View> : null}
              <Txt variant="title" center={Boolean(shown.options.art)}>{shown.options.title}</Txt>
              {shown.options.body ? <Txt color="muted" center={Boolean(shown.options.art)}>{shown.options.body}</Txt> : null}
              {shown.kind === 'prompt' ? (
                <Field
                  label={shown.options.label}
                  accessibilityLabel={shown.options.label ?? shown.options.title}
                  placeholder={shown.options.placeholder}
                  value={text}
                  onChangeText={setText}
                  maxLength={shown.options.maxLength}
                  secureTextEntry={shown.options.secure}
                  keyboardType={shown.options.keyboardType}
                  autoFocus
                  onSubmitEditing={() => answer(true)}
                />
              ) : null}
              <View style={styles.buttons}>
                {shown.kind !== 'alert' ? (
                  <Button title={shown.options.cancelLabel ?? t('common.cancel')} variant="secondary" style={styles.button} onPress={() => answer(false)} />
                ) : null}
                <Button
                  title={shown.options.confirmLabel ?? t('common.ok')}
                  variant={shown.options.danger ? 'danger' : 'primary'}
                  disabled={shown.kind === 'prompt' && text.trim() === ''}
                  style={styles.button}
                  onPress={() => answer(true)}
                />
              </View>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress, backgroundColor: colors.overlay }]}>
              <Pressable style={{ flex: 1 }} onPress={() => answer(false)} accessibilityLabel={t('common.cancel')} />
            </Animated.View>
          </KeyboardAvoidingView>
        </Modal>
      ) : null}
    </DialogContext.Provider>
  );
}

export function useDialog(): DialogApi {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialog must be used inside DialogProvider');
  return ctx;
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { zIndex: 1, width: '100%', maxWidth: 400, padding: 22, gap: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 6 },
  // Two halves while the words fit, one under the other when they do not.
  button: { flexGrow: 1, minWidth: '45%', maxWidth: '100%' },
});
