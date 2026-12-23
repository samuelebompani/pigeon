import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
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
      // While the app is open we show a WhatsApp-style in-app banner instead.
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function isAppVisible(): boolean {
  if (Platform.OS === 'web') {
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  }
  return AppState.currentState === 'active';
}

/** System/browser notification used only when the app/tab is in the background (web). */
async function showWebNotification(
  title: string,
  body: string,
  chatId: number,
  locale: string,
  onOpen: () => void,
): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const options: NotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `pigeon-chat-${chatId}`,
    lang: locale,
    data: { chatId },
  };
  try {
    // Prefer the service worker: mobile Chrome and iOS only allow notifications from it.
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.showNotification(title, options);
        return;
      }
    }
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
      onOpen();
    };
  } catch {
    // Notifications are best-effort and may be blocked by the browser.
  }
}

/**
 * Watches realtime events while the app is open: shows a WhatsApp-style banner
 * (or a browser notification when the tab is hidden) for messages in chats the
 * user isn't currently looking at. Tapping opens the chat, both for in-app
 * notifications and for OS push notifications received while the app was closed.
 */
export function GlobalNotifier() {
  const router = useRouter();
  const { session } = useAuth();
  const { showNotification } = useToast();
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
      // FCM data values can arrive as strings on Android, so accept both.
      const chatId = Number(data?.chatId);
      if (Number.isFinite(chatId) && chatId > 0) {
        lastHandledResponse.current = id;
        router.push(`/chat/${chatId}` as never);
      }
    };
    const sub = Notifications.addNotificationResponseReceivedListener(openFromResponse);
    Notifications.getLastNotificationResponseAsync().then(openFromResponse).catch(() => undefined);
    return () => sub.remove();
  }, [router]);

  // Web: the service worker tells the open tab to navigate when a notification is clicked.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; chatId?: unknown } | null;
      if (data?.type === 'pigeon:open-chat' && typeof data.chatId === 'number') {
        router.push(`/chat/${data.chatId}` as never);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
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
    const sender = event.sender;
    const title = sender?.name || (isPigeon ? t('avatar.pigeon') : t('app.name'));
    const avatarEmoji = sender?.avatarEmoji || 'pigeon';
    const avatarColor = sender?.avatarColor || 'amber';
    const openChat = () => router.push(`/chat/${event.chatId}` as never);

    if (isAppVisible()) {
      showNotification({
        chatId: event.chatId,
        title,
        body: preview,
        avatarEmoji,
        avatarColor,
        isPigeon,
        sentAt: event.message.createdAt,
        onPress: openChat,
      });
    } else if (Platform.OS === 'web') {
      // Native background notifications are delivered by Expo Push from the server.
      void showWebNotification(title, preview, event.chatId, locale, openChat);
    }
  });

  return null;
}
