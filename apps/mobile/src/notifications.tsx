import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { getActiveFocusChatId, useRealtime } from './realtime';
import { useToast } from './toast';
import { useI18n } from './i18n';
import { useAuth } from './auth';

// Foreground presentation for OS notifications (native builds).
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Watches realtime events while the app is open: shows an in-app toast (and a
 * browser notification on the web when permitted) for messages in chats the
 * user isn't currently looking at. Tapping opens the chat, both for in-app
 * notifications and for OS push notifications received while the app was closed.
 */
export function GlobalNotifier() {
  const router = useRouter();
  const { session } = useAuth();
  const { showToast } = useToast();
  const { t, locale } = useI18n();
  const lastHandledResponse = useRef<string | null>(null);

  // Native: tapping a push notification (including cold start) opens its chat.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const openFromResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (lastHandledResponse.current === id) return;
      const data = response.notification.request.content.data as { chatId?: unknown } | null;
      if (typeof data?.chatId === 'number') {
        lastHandledResponse.current = id;
        router.push(`/chat/${data.chatId}` as never);
      }
    };
    const sub = Notifications.addNotificationResponseReceivedListener(openFromResponse);
    Notifications.getLastNotificationResponseAsync().then(openFromResponse).catch(() => undefined);
    return () => sub.remove();
  }, [router]);

  useRealtime((event) => {
    if (event.type !== 'message:new' || !session) return;
    // Suppress only when this chat is open in a visible app window/tab.
    if (getActiveFocusChatId() === event.chatId) return;
    if (event.message.userId === session.user.id) return;
    const isPigeon = event.message.userId === null;
    // Respect the notification preferences from the profile.
    if (isPigeon ? !session.user.notifyPigeon : !session.user.notifyMessages) return;

    const preview = event.message.sticker ? t('home.lastSticker') : event.message.content;
    const title = isPigeon ? 'Pip 🕊️' : t('app.name');
    showToast(`${title} · ${preview}`, {
      onPress: () => router.push(`/chat/${event.chatId}` as never),
    });
    if (
      Platform.OS === 'web' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        const notification = new Notification(isPigeon ? 'Pip 🕊️' : t('app.name'), {
          body: preview,
          tag: `pigeon-chat-${event.chatId}`,
          lang: locale,
        });
        notification.onclick = () => {
          window.focus();
          router.push(`/chat/${event.chatId}` as never);
          notification.close();
        };
      } catch {
        // some browsers only allow notifications from a service worker
      }
    }
  });

  return null;
}
