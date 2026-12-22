import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, shadow } from './theme';

type ToastTone = 'default' | 'error' | 'success';

type ToastOptions = {
  tone?: ToastTone;
  duration?: number;
  onPress?: () => void;
};

type Toast = ToastOptions & { id: number; message: string };

type ToastValue = {
  showToast: (message: string, options?: ToastOptions) => void;
};

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);

  const showToast = useCallback((message: string, options: ToastOptions = {}) => {
    counter.current += 1;
    const id = counter.current;
    setToast({ message, ...options, id });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, options.duration ?? 3200);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastHost toast={toast} onDismiss={() => setToast(null)} />
    </ToastContext.Provider>
  );
}

function ToastHost({ toast, onDismiss }: { toast: Toast | null; onDismiss: () => void }) {
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  const background =
    toast.tone === 'error' ? colors.red : toast.tone === 'success' ? colors.greenStrong : colors.textStrong;
  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 10 }]}>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          toast.onPress?.();
          onDismiss();
        }}
        style={[styles.toast, { backgroundColor: background }]}
      >
        <Text style={styles.text}>{toast.message}</Text>
      </Pressable>
    </View>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1000,
    paddingHorizontal: 16,
    ...(Platform.OS === 'web' ? ({ pointerEvents: 'none' } as object) : null),
  },
  toast: {
    maxWidth: 520,
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    ...shadow.md,
  },
  text: {
    color: colors.white,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
