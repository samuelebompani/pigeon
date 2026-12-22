import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { getFocusChatId, useRealtime } from './realtime';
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
 * user isn't currently looking at. Tapping opens the chat.
 */
export function GlobalNotifier() {
  const router = useRouter();
  const { session } = useAuth();
  const { showToast } = useToast();
  const { t, locale } = useI18n();

  useRealtime((event) => {
    if (event.type !== 'message:new' || !session) return;
    if (getFocusChatId() === event.chatId) return;
    if (event.message.userId === session.user.id) return;
    const isPigeon = event.message.userId === null;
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
        // eslint-disable-next-line no-new
        new Notification(isPigeon ? 'Pip 🕊️' : t('app.name'), {
          body: preview,
          tag: `pigeon-chat-${event.chatId}`,
          lang: locale,
        });
      } catch {
        // some browsers only allow notifications from a service worker
      }
    }
  });

  return null;
}
