import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatListTime } from './format';
import { useI18n } from './i18n';
import { colors, fonts, radius, shadow } from './theme';
import { Avatar } from './components/Avatar';

type ToastTone = 'default' | 'error' | 'success';

type ToastOptions = {
  tone?: ToastTone;
  duration?: number;
  onPress?: () => void;
};

type Toast = ToastOptions & { id: number; message: string };

/** WhatsApp-style banner shown when a message arrives in a chat you are not looking at. */
export type InAppNotificationInput = {
  chatId: number;
  title: string;
  body: string;
  avatarEmoji: string;
  avatarColor: string;
  isPigeon?: boolean;
  sentAt?: string;
  onPress?: () => void;
};

type Banner = InAppNotificationInput & { id: number };

type ToastValue = {
  showToast: (message: string, options?: ToastOptions) => void;
  showNotification: (notification: InAppNotificationInput) => void;
  dismissNotification: (id?: number) => void;
};

const ToastContext = createContext<ToastValue | null>(null);
const BANNER_DURATION_MS = 5200;
const BANNER_QUEUE_MAX = 3;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);

  const showToast = useCallback((message: string, options: ToastOptions = {}) => {
    counter.current += 1;
    const id = counter.current;
    setToast({ message, ...options, id });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, options.duration ?? 3200);
  }, []);

  const dismissNotification = useCallback((id?: number) => {
    setBanners((current) => {
      if (current.length === 0) return current;
      if (id === undefined) return current.slice(1);
      return current.filter((banner) => banner.id !== id);
    });
  }, []);

  const showNotification = useCallback((notification: InAppNotificationInput) => {
    counter.current += 1;
    const id = counter.current;
    setBanners((current) => {
      const next = { ...notification, id };
      const sameChat = current.findIndex((banner) => banner.chatId === notification.chatId);
      if (sameChat >= 0) {
        // One banner per conversation: a new message updates it and restarts the timer.
        const updated = [...current];
        updated[sameChat] = next;
        return updated;
      }
      const appended = [...current, next];
      return appended.slice(-BANNER_QUEUE_MAX);
    });
  }, []);

  const activeBanner = banners[0] ?? null;
  useEffect(() => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    if (!activeBanner) return;
    const id = activeBanner.id;
    bannerTimer.current = setTimeout(() => {
      setBanners((current) => (current[0]?.id === id ? current.slice(1) : current));
    }, BANNER_DURATION_MS);
    return () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    };
  }, [activeBanner]);

  const value = useMemo(
    () => ({ showToast, showNotification, dismissNotification }),
    [showToast, showNotification, dismissNotification],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <OverlayHost
        toast={toast}
        banner={activeBanner}
        onDismissToast={() => setToast(null)}
        onDismissBanner={(id) => dismissNotification(id)}
      />
    </ToastContext.Provider>
  );
}

function OverlayHost({
  toast,
  banner,
  onDismissToast,
  onDismissBanner,
}: {
  toast: Toast | null;
  banner: Banner | null;
  onDismissToast: () => void;
  onDismissBanner: (id: number) => void;
}) {
  const insets = useSafeAreaInsets();
  if (!toast && !banner) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 8 }]}>
      {banner ? (
        <NotificationBanner key={banner.id} banner={banner} onDismiss={() => onDismissBanner(banner.id)} />
      ) : null}
      {toast ? <ToastCard toast={toast} onDismiss={onDismissToast} /> : null}
    </View>
  );
}

function NotificationBanner({ banner, onDismiss }: { banner: Banner; onDismiss: () => void }) {
  const { t, locale } = useI18n();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-96, 0] });

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          opacity: anim,
          transform: [{ translateY }],
        },
      ]}
    >
      <Pressable
        style={styles.bannerMain}
        onPress={() => {
          banner.onPress?.();
          onDismiss();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${banner.title}: ${banner.body}`}
      >
        <Avatar emoji={banner.avatarEmoji} color={banner.avatarColor} size={44} />
        <View style={styles.bannerText}>
          <View style={styles.bannerTop}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {banner.title}
            </Text>
            {banner.sentAt ? (
              <Text style={styles.bannerTime}>{formatListTime(banner.sentAt, locale)}</Text>
            ) : null}
          </View>
          <Text style={styles.bannerBody} numberOfLines={2}>
            {banner.body}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onDismiss}
        hitSlop={10}
        style={styles.bannerClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      >
        <Ionicons name="close" size={16} color={colors.muted} />
      </Pressable>
    </Animated.View>
  );
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const background =
    toast.tone === 'error' ? colors.red : toast.tone === 'success' ? colors.greenStrong : colors.textStrong;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        toast.onPress?.();
        onDismiss();
      }}
      style={[styles.toast, { backgroundColor: background }]}
    >
      <Text style={styles.toastText}>{toast.message}</Text>
    </Pressable>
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
    gap: 8,
    zIndex: 1000,
    elevation: 24,
    paddingHorizontal: 10,
    ...(Platform.OS === 'web' ? ({ pointerEvents: 'none' } as object) : null),
  },
  banner: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(29, 39, 49, 0.06)',
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 8,
    gap: 4,
    ...shadow.md,
    elevation: 12,
  },
  bannerMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  bannerText: { flex: 1, minWidth: 0, gap: 1 },
  bannerTop: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  bannerTitle: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    color: colors.textStrong,
  },
  bannerTime: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.faint },
  bannerBody: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.muted,
  },
  bannerClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  toast: {
    maxWidth: 520,
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    ...shadow.md,
    elevation: 12,
  },
  toastText: {
    color: colors.white,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
