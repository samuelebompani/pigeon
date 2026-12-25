import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import type { NotificationResponse } from 'expo-notifications';
import type { MessageV2 } from '@pigeon/shared';
import { useAuth } from './auth';
import { store } from './data/client';
import { chatTitle, displayName, isMuted } from './data/model';
import { useI18n } from './i18n';
import { isAppVisible } from './lifecycle';
import { plainText } from './chat/text';
import { messagePreview } from './message-preview';
import { getNotifications } from './native-modules';
import { getCurrentPath, isStarting, openChat, rememberPath, unlessUnsaved } from './navigation';
import { getPushStatus, syncPushRegistration } from './push';
import { getActiveFocusChatId, useRealtime } from './realtime';
import { useSecretChats } from './data';
import { useToast } from './toast';

/** System notification from an open but hidden tab, for browsers without Web Push. */
async function showTabNotification(title: string, body: string, chatId: number, onOpen: () => void): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  // With Web Push on, the server already sends this one.
  if ((await getPushStatus()) === 'enabled') return;
  const options: NotificationOptions = { body, icon: '/icons/icon-192.png', tag: `chat-${chatId}`, data: { chatId } };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, options);
      return;
    }
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
      onOpen();
    };
  } catch {
    // best effort
  }
}

const SEALED_BANNER = -1;

/** In-app banners for other chats, and opening the right chat when a notification is tapped. Mounted once. */
export function GlobalNotifier() {
  const router = useRouter();
  const { session } = useAuth();
  const { showNotification, showToast } = useToast();
  const { t } = useI18n();
  const lastHandled = useRef<string | null>(null);
  const userId = session?.user.id ?? null;
  const { chats: sealed } = useSecretChats();
  const path = usePathname();
  const latest = useRef({ sealed, path });
  latest.current = { sealed, path };

  useEffect(() => {
    if (userId !== null) void syncPushRegistration({ promptIfNeeded: true });
  }, [userId]);

  useEffect(() => {
    // Sealed letters have pages of their own: the chat page does not know them.
    const openFrom = (chatId: number, secret = latest.current.sealed.some((c) => c.chatId === chatId)) => {
      const target = `/secret/${chatId}`;
      if (isStarting()) rememberPath(secret ? target : `/chat/${chatId}`);
      else if (!secret) openChat(router, chatId);
      else if (getCurrentPath() !== target) {
        if (Platform.OS !== 'web') router.dismissTo('/home' as never);
        router.navigate(target as never);
      }
    };
    /** The server has a problem: only administrators get this one. */
    const openAdmin = () => {
      if (isStarting()) rememberPath('/admin', true);
      else unlessUnsaved(() => { router.dismissTo('/profile' as never); router.navigate('/admin' as never); });
    };
    if (Platform.OS === 'web') {
      const worker = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
      const onMessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; chatId?: unknown; secret?: boolean } | null;
        if (data?.type === 'pigeon:open-chat' && Number(data.chatId) > 0) openFrom(Number(data.chatId), data.secret || undefined);
        if (data?.type === 'pigeon:open-admin') openAdmin();
        if (data?.type === 'pigeon:resubscribe') void syncPushRegistration();
      };
      worker?.addEventListener('message', onMessage);
      return () => worker?.removeEventListener('message', onMessage);
    }
    const Notifications = getNotifications();
    if (!Notifications) return;
    try {
      // With the app open we show our own banner instead of the system one.
      Notifications.setNotificationHandler({
        handleNotification: async ({ request }) => ({
          shouldShowBanner: Boolean(request.content.data?.admin), shouldShowList: Boolean(request.content.data?.admin), shouldPlaySound: true, shouldSetBadge: false,
        }),
      });
      const open = (response: NotificationResponse | null) => {
        const request = response?.notification.request;
        if (!request || lastHandled.current === request.identifier) return;
        lastHandled.current = request.identifier;
        // FCM may deliver numbers as text.
        const data = request.content.data as { chatId?: unknown; secret?: unknown; admin?: unknown } | null;
        const chatId = Number(data?.chatId);
        if (data?.admin) openAdmin();
        else if (chatId > 0) openFrom(chatId, Boolean(data?.secret));
        // Otherwise the same tap would be handled again after a restart or another login.
        Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      };
      const sub = Notifications.addNotificationResponseReceivedListener(open);
      Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
      return () => sub.remove();
    } catch (err) {
      console.warn('[push] listeners not available:', (err as Error).message);
      return undefined;
    }
  }, [router]);

  useRealtime((event) => {
    if (event.type === 'outbox:unsaved') showToast(t('chat.delivery.unsaved'), { tone: 'error', duration: 8000 });
    const letter = event.type === 'secret:envelope' && event.envelope.senderId !== userId;
    const request = event.type === 'secret:updated' && event.chat.status === 'pending' && !event.chat.requestedByMe;
    if (letter || request) {
      if (!session?.user.notifyMessages || (isAppVisible() && latest.current.path.startsWith('/secret'))) return;
      // Same words as the notification from the server: never who, never what.
      const body = t(letter ? 'home.sealed.letter_one' : 'home.sealed.request');
      const open = () => router.navigate('/secret' as never);
      if (isAppVisible()) {
        // One banner for all of them, so that several do not queue up.
        showNotification({ chatId: SEALED_BANNER, title: t('secret.title'), body, avatarEmoji: 'pigeon', avatarColor: 'violet', onPress: open });
      } else if (Platform.OS === 'web') {
        void showTabNotification(t('app.name'), body, event.type === 'secret:envelope' ? event.envelope.chatId : event.chat.chatId, open);
      }
      return;
    }
    if (event.type !== 'message:new' || !session || getActiveFocusChatId() === event.chatId) return;
    const message = event.message as MessageV2;
    if (message.userId === session.user.id || message.authorKind === 'system') return;
    const isPigeon = message.authorKind === 'pigeon' || message.userId === null;
    if (isPigeon ? !session.user.notifyPigeon : !session.user.notifyMessages) return;
    // In its nest the pigeon says the same thing with its own bubble.
    if (isPigeon && isAppVisible() && latest.current.path === `/nest/${event.chatId}`) return;
    const chat = store.getConversation(event.chatId);
    const mentioned = message.mentions?.includes(session.user.id);
    if (chat && (isMuted(chat.settings) || chat.settings.archived) && !mentioned) return;

    const author = message.author ? displayName(message.author) : event.sender?.name ?? t('avatar.pigeon');
    const preview = plainText(messagePreview(message, t));
    const title = chat?.group ? chatTitle(chat) : author;
    const body = chat?.group ? `${author}: ${preview}` : preview;
    const open = () => openChat(router, event.chatId);
    if (isAppVisible()) {
      showNotification({
        chatId: event.chatId, title, body, isPigeon, sentAt: message.createdAt, onPress: open,
        avatarEmoji: event.sender?.avatarEmoji || 'pigeon', avatarColor: event.sender?.avatarColor || 'amber',
        avatarUrl: message.author?.avatarUrl ?? null,
      });
    } else if (Platform.OS === 'web') {
      void showTabNotification(title, body, event.chatId, open);
    }
  });

  return null;
}
