import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet,
  useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { ModalToasts } from '../toast';
import { useBackCloses } from './back';
import { closedKeyboard } from './hardware-back';
import { IconButton } from './Button';
import { NATIVE_DRIVER, useReducedMotion, useWebKeyboardInset, useWide } from './hooks';
import { Txt } from './Txt';

/** Browsers: after closing, the keyboard goes on from where it was. Text fields decide for themselves. */
function useFocusReturns(visible: boolean, mounted: boolean): void {
  const before = useRef<HTMLElement | null>(null);
  const was = useRef(false);
  // Read while rendering: the modal takes the focus as soon as it is there.
  if (Platform.OS === 'web' && visible && !was.current) before.current = document.activeElement as HTMLElement | null;
  was.current = visible;
  useEffect(() => {
    if (Platform.OS !== 'web' || mounted) return;
    const target = before.current;
    before.current = null;
    if (target?.isConnected && document.activeElement === document.body && !/^(INPUT|TEXTAREA)$/.test(target.tagName)) target.focus({ preventScroll: true });
  }, [mounted]);
}

/** Runs a modal's entrance and exit, and keeps it mounted until the exit is over. */
export function useModalMotion(visible: boolean): { mounted: boolean; progress: Animated.Value } {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  useFocusReturns(visible, mounted || visible);
  useEffect(() => {
    if (visible) setMounted(true);
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0, duration: reduced ? 0 : visible ? 240 : 170,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.quad), useNativeDriver: NATIVE_DRIVER,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [visible, reduced, progress]);
  return { mounted: mounted || visible, progress };
}

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Stays below the scrolling content, for the main button. */
  footer?: React.ReactNode;
  maxWidth?: number;
  /** False when the content has its own list. */
  scroll?: boolean;
};

/** Bottom sheet on phones, centred card on wide windows. Android back, Escape and a swipe down close it. */
export function Sheet({ visible, onClose, title, children, footer, maxWidth = 560, scroll = true }: SheetProps) {
  const { colors, shadow } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const { height } = useWindowDimensions();
  const webInset = useWebKeyboardInset();
  const { mounted, progress } = useModalMotion(visible);
  const drag = useRef(new Animated.Value(0)).current;
  const close = useRef(onClose);
  close.current = onClose;
  useBackCloses(visible, onClose);

  useEffect(() => {
    if (visible) drag.setValue(0);
  }, [visible, drag]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 90 || g.vy > 0.9) close.current();
      else Animated.spring(drag, { toValue: 0, useNativeDriver: NATIVE_DRIVER }).start();
    },
    onPanResponderTerminate: () => drag.setValue(0),
  }), [drag]);

  if (!mounted) return null;
  const slide = progress.interpolate({ inputRange: [0, 1], outputRange: [wide ? 24 : Math.min(height * 0.5, 420), 0] });
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => { if (!closedKeyboard()) onClose(); }} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        style={[styles.root, wide ? { justifyContent: 'center' } : null, { paddingBottom: webInset }]}
      >
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet, shadow.lg,
            {
              maxWidth, backgroundColor: colors.surface, borderColor: colors.border, opacity: wide ? progress : 1,
              paddingBottom: wide ? 20 : Math.max(insets.bottom, 16), transform: [{ translateY: Animated.add(slide, drag) }],
            },
            wide ? { borderRadius: 28 } : null,
          ]}
        >
          <View {...(wide ? {} : pan.panHandlers)}>
            {wide ? null : <View style={[styles.grip, { backgroundColor: colors.borderStrong }]} />}
            {title ? (
              <View style={styles.header}>
                <Txt variant="title" style={{ flex: 1 }}>{title}</Txt>
                <IconButton icon="close" label={t('common.close')} tone="soft" size={36} iconSize={19} onPress={onClose} />
              </View>
            ) : null}
          </View>
          {scroll ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={styles.content}
            >
              {children}
            </ScrollView>
          ) : <View style={{ flexShrink: 1 }}>{children}</View>}
          {footer ? <View style={{ paddingTop: 12 }}>{footer}</View> : null}
        </Animated.View>
        {/* After the content: the keyboard starts from the first thing inside. */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress, backgroundColor: colors.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        </Animated.View>
      </KeyboardAvoidingView>
      <ModalToasts open={visible} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    zIndex: 1, width: '100%', maxHeight: '90%', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    borderWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingHorizontal: 20,
  },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  content: { paddingTop: 4, paddingBottom: 8, gap: 12 },
});
