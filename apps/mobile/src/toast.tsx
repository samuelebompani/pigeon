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
import { haptic } from './haptics';
import { fonts, makeStyles, useTheme } from './theme';
import { Avatar } from './ui/Avatar';
import { NATIVE_DRIVER, useReducedMotion, useWide } from './ui/hooks';

/** Back, the name and the buttons of a screen stay free: this is how tall its header is. */
const HEADER = 60;
/** Wide windows: at the foot of the chat list, right of the tabs (TabsShell, TwoPane). */
const LIST_LEFT = 84;
const LIST_WIDTH = 360;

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
  avatarUrl?: string | null;
  isPigeon?: boolean;
  sentAt?: string;
  onPress?: () => void;
};

type Banner = InAppNotificationInput & { id: number };

type ToastValue = {
  showToast: (message: string, options?: ToastOptions) => void;
  showNotification: (notification: InAppNotificationInput) => void;
  dismissNotification: (id?: number) => void;
  /** The chat is on screen now: its banner has nothing left to say. */
  dismissChat: (chatId: number) => void;
};

const ToastContext = createContext<ToastValue | null>(null);
/** What to show, for the hosts inside modals; `claim` makes one of them the only host. */
const ToastHostContext = createContext<{ toast: Toast | null; dismiss: () => void; claim: () => () => void } | null>(null);
const BANNER_DURATION_MS = 5200;
const BANNER_QUEUE_MAX = 3;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);
  const [modals, setModals] = useState(0);
  const claim = useCallback(() => {
    setModals((n) => n + 1);
    return () => setModals((n) => n - 1);
  }, []);

  const showToast = useCallback((message: string, options: ToastOptions = {}) => {
    counter.current += 1;
    const id = counter.current;
    if (options.tone === 'error') haptic('error');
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

  const dismissChat = useCallback((chatId: number) => {
    setBanners((current) => (current.some((b) => b.chatId === chatId) ? current.filter((b) => b.chatId !== chatId) : current));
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
    () => ({ showToast, showNotification, dismissNotification, dismissChat }),
    [showToast, showNotification, dismissNotification, dismissChat],
  );

  const dismissToast = useCallback(() => setToast(null), []);
  const host = useMemo(() => ({ toast, dismiss: dismissToast, claim }), [toast, dismissToast, claim]);

  return (
    <ToastContext.Provider value={value}>
      <ToastHostContext.Provider value={host}>{children}</ToastHostContext.Provider>
      <OverlayHost
        toast={modals > 0 ? null : toast}
        banner={activeBanner}
        onDismissToast={dismissToast}
        onDismissBanner={(id) => dismissNotification(id)}
      />
    </ToastContext.Provider>
  );
}

/** Put it last inside a <Modal>: a modal is a window of its own and hides the messages of the app under it. */
export function ModalToasts({ open = true, belowHeader = false }: {
  /** False while the modal closes: the note then belongs to the screen under it. */
  open?: boolean;
  /** For full-screen modals with buttons along the top. */
  belowHeader?: boolean;
}) {
  const host = useContext(ToastHostContext);
  const claim = host?.claim;
  useEffect(() => (open ? claim?.() : undefined), [open, claim]);
  return host && open ? <OverlayHost place={belowHeader ? 'header' : 'top'} toast={host.toast} banner={null} onDismissToast={host.dismiss} onDismissBanner={() => undefined} /> : null;
}

function OverlayHost({
  place = 'screen',
  toast,
  banner,
  onDismissToast,
  onDismissBanner,
}: {
  place?: 'screen' | 'header' | 'top';
  toast: Toast | null;
  banner: Banner | null;
  onDismissToast: () => void;
  onDismissBanner: (id: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const wide = useWide();
  if (!toast && !banner) return null;
  const where = place === 'screen' && wide ? { left: LIST_LEFT, width: LIST_WIDTH, right: undefined, bottom: 14 }
    : { top: insets.top + 8 + (place === 'top' ? 0 : HEADER) };
  return (
    <View pointerEvents="box-none" style={[styles.host, where]} testID="toasts">
      {banner ? (
        <NotificationBanner key={banner.id} banner={banner} onDismiss={() => onDismissBanner(banner.id)} />
      ) : null}
      {toast ? <ToastCard toast={toast} onDismiss={onDismissToast} /> : null}
    </View>
  );
}

function NotificationBanner({ banner, onDismiss }: { banner: Banner; onDismiss: () => void }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const reduced = useReducedMotion();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: reduced ? 0 : 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  }, [anim, reduced]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] });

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
        <Avatar emoji={banner.avatarEmoji} color={banner.avatarColor} url={banner.avatarUrl} size={44} />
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
  const { colors } = useTheme();
  const styles = useStyles();
  const [background, color] = toast.tone === 'error' ? [colors.red, colors.onDanger]
    : toast.tone === 'success' ? [colors.green, colors.onPrimary] : [colors.toast, colors.onToast];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        toast.onPress?.();
        onDismiss();
      }}
      style={[styles.toast, { backgroundColor: background }]}
    >
      <Text style={[styles.toastText, { color }]} accessibilityLiveRegion="polite">{toast.message}</Text>
    </Pressable>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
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
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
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
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
}));
