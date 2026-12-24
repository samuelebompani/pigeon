import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { EventSubscription } from 'expo';
import { api, getApiSession } from './api';
import { lightColors } from './palette';
import { getDevice, getNotifications } from './native-modules';
import { storage } from './storage';

const PUSH_TOKEN_KEY = 'pigeon.pushToken';
// Whether we already asked for permission, so nobody is nagged on every launch.
const PUSH_PROMPTED_KEY = 'pigeon.pushPrompted';
// Set while this phone's token still has to be destroyed after a logout.
const PUSH_REVOKE_KEY = 'pigeon.pushRevoke';
const ANDROID_CHANNEL_ID = 'default';
const isNative = Platform.OS !== 'web';

export type PushEnableResult = 'enabled' | 'denied' | 'unavailable';
export type PushStatus = 'enabled' | 'off' | 'denied' | 'unavailable' | 'needsInstall';

function projectId(): string | null {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

// --- Native (Expo push) ------------------------------------------------------------
/** High-importance channel so heads-up notifications actually pop up on Android. */
export async function ensureAndroidChannel(): Promise<void> {
  const Notifications = getNotifications();
  if (Platform.OS !== 'android' || !Notifications) return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Pigeon',
    description: 'Nuovi messaggi e versi dei piccioni',
    importance: Notifications.AndroidImportance.HIGH,
    // The lock screen hides the text when the phone is set to hide private content.
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: lightColors.primary,
    sound: 'default',
    showBadge: true,
    enableVibrate: true,
    enableLights: true,
  });
}

/** Token this phone last registered, if any. */
export const getStoredPushToken = (): Promise<string | null> =>
  (isNative ? storage.get(PUSH_TOKEN_KEY) : Promise.resolve(null));

let registering: Promise<string | null> | null = null;
let lastDeviceToken: string | null = null;
let lastRegistered: string | null = null;

/**
 * Gets the Expo token and gives it to the server. Permission must be granted already.
 *
 * On Android asking for the device token also fires the "new token" listener. The listener used to call this
 * function again without the token, which asked again, and so on forever. Now the token is passed in and an
 * unchanged one is ignored.
 */
async function register(deviceToken?: string): Promise<string | null> {
  if (registering) return registering;
  registering = (async () => {
    // A token still being destroyed must not be given to the next account.
    await finishUnregisterPush();
    const Notifications = getNotifications();
    const id = projectId();
    if (!Notifications || !getDevice()?.isDevice || !id || !getApiSession()) return null;
    await ensureAndroidChannel();
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') return null;
    const device = deviceToken
      ? { type: Platform.OS as 'android' | 'ios', data: deviceToken }
      : await Notifications.getDevicePushTokenAsync();
    lastDeviceToken = String(device.data);
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id, devicePushToken: device });
    const binding = `${getApiSession()?.user.id}:${token}`;
    if (binding !== lastRegistered) {
      await api('/api/push/token', { method: 'POST', body: { token, platform: Platform.OS } });
      await storage.set(PUSH_TOKEN_KEY, token);
      lastRegistered = binding;
      watchToken();
    }
    return token;
  })().finally(() => {
    registering = null;
  });
  return registering;
}

let tokenListener: EventSubscription | null = null;
function watchToken(): void {
  const Notifications = getNotifications();
  if (tokenListener || !Notifications) return;
  tokenListener = Notifications.addPushTokenListener((token) => {
    const next = String(token.data);
    if (next === lastDeviceToken) return;
    void register(next).catch(() => undefined);
  });
}

const soon = (work: Promise<void>) => Promise.race([work, new Promise<void>((resolve) => setTimeout(resolve, 5000))]);

let revoking: Promise<void> | null = null;
/**
 * Destroys the phone's own token after a logout. The server may never have heard of the logout (no network), and
 * would go on sending previews of the old account's messages. Tried again until it works.
 */
export function finishUnregisterPush(): Promise<void> {
  if (!isNative) return Promise.resolve();
  revoking ??= (async () => {
    if ((await storage.get(PUSH_REVOKE_KEY)) !== '1') return;
    const Notifications = getNotifications();
    if (!Notifications) return;
    await Notifications.unregisterForNotificationsAsync();
    lastDeviceToken = null;
    await storage.remove(PUSH_REVOKE_KEY);
  })().catch(() => undefined).finally(() => {
    revoking = null;
  });
  return revoking;
}

/** Unbinds this device from the current user (call before logging out or deleting the account). */
export async function unregisterPush(): Promise<void> {
  if (!isNative) {
    await disableWebPush();
    return;
  }
  const token = await storage.get(PUSH_TOKEN_KEY);
  lastRegistered = null;
  await storage.remove(PUSH_TOKEN_KEY);
  if (!token) return;
  await storage.set(PUSH_REVOKE_KEY, '1');
  await Promise.all([forgetOnServer(token), soon(finishUnregisterPush())]);
}

async function forgetOnServer(token: string): Promise<void> {
  try {
    await api('/api/push/token', { method: 'DELETE', body: { token }, timeoutMs: 5000 });
  } catch {
    // the server drops the token together with the session
  }
}

/** After login: binds the device again if allowed, or asks once like any chat app does. */
export async function syncPushRegistration(opts: { promptIfNeeded?: boolean } = {}): Promise<void> {
  try {
    if (!isNative) {
      // Browsers only allow the question after a tap, so here we just renew an existing subscription.
      if (webPushSupported() && Notification.permission === 'granted') await subscribeWeb(false);
      return;
    }
    const Notifications = getNotifications();
    if (!Notifications) return;
    await ensureAndroidChannel();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.status === 'granted') {
      await register();
      return;
    }
    if (!opts.promptIfNeeded || !permission.canAskAgain) return;
    if ((await storage.get(PUSH_PROMPTED_KEY)) === '1') return;
    await storage.set(PUSH_PROMPTED_KEY, '1');
    if ((await Notifications.requestPermissionsAsync()).status === 'granted') await register();
  } catch (err) {
    // Best effort: Expo Go, simulators and phones without Google Play services end up here.
    console.warn('[push] registration skipped:', (err as Error).message);
  }
}

// --- Web Push -------------------------------------------------------------------------
const WEB_PUSH_OFF_KEY = 'pigeon.webPushOff';

function webPushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** iPhone and iPad only allow notifications for apps added to the home screen. */
export function needsHomeScreenInstall(): boolean {
  if (isNative || typeof navigator === 'undefined') return false;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true;
  return apple && !standalone;
}

export function decodeKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null | undefined, key: Uint8Array): boolean {
  if (!current || current.byteLength !== key.length) return false;
  return new Uint8Array(current).every((byte, i) => byte === key[i]);
}

async function subscribeWeb(byUser: boolean): Promise<void> {
  if (!byUser && (await storage.get(WEB_PUSH_OFF_KEY)) === '1') return;
  // `ready` never settles when no worker was registered (development), so look first.
  if (!(await navigator.serviceWorker.getRegistration())) throw new Error('no service worker');
  const registration = await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>('/api/push/web/key');
  const key = decodeKey(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made for another server key would never deliver anything.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  await api('/api/push/web/subscription', { method: 'POST', body: { endpoint, keys } });
  await storage.remove(WEB_PUSH_OFF_KEY);
}

async function currentWebSubscription(): Promise<PushSubscription | null> {
  if (!webPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function disableWebPush(): Promise<void> {
  try {
    const subscription = await currentWebSubscription();
    if (!subscription) return;
    await api('/api/push/web/subscription', { method: 'DELETE', body: { endpoint: subscription.endpoint }, timeoutMs: 5000 })
      .catch(() => undefined);
    await subscription.unsubscribe();
  } catch {
    // nothing to undo
  }
}

// --- For screens ----------------------------------------------------------------------------
export async function getPushStatus(): Promise<PushStatus> {
  if (isNative) {
    const Notifications = getNotifications();
    if (!Notifications || !getDevice()?.isDevice || !projectId()) return 'unavailable';
    const permission = await Notifications.getPermissionsAsync().catch(() => null);
    if (!permission) return 'unavailable';
    if (permission.status === 'granted') return 'enabled';
    return permission.canAskAgain ? 'off' : 'denied';
  }
  if (needsHomeScreenInstall()) return 'needsInstall';
  if (!webPushSupported()) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentWebSubscription().catch(() => null)) ? 'enabled' : 'off';
}

/** Turns notifications on. Call it straight from a tap: browsers refuse the question otherwise. */
export async function enablePushOnDevice(): Promise<PushEnableResult> {
  try {
    if (!isNative) {
      if (!webPushSupported()) return 'unavailable';
      if ((await Notification.requestPermission()) !== 'granted') return 'denied';
      await subscribeWeb(true);
      return 'enabled';
    }
    const Notifications = getNotifications();
    if (!Notifications || !getDevice()?.isDevice || !projectId()) return 'unavailable';
    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted') permission = await Notifications.requestPermissionsAsync();
    if (permission.status !== 'granted') return 'denied';
    return (await register()) ? 'enabled' : 'unavailable';
  } catch (err) {
    console.warn('[push] could not enable:', (err as Error).message);
    return 'unavailable';
  }
}

/** Turns notifications off on this device (web). On phones this is done in the system settings. */
export async function disablePushOnDevice(): Promise<void> {
  if (isNative) return;
  await storage.set(WEB_PUSH_OFF_KEY, '1');
  await disableWebPush();
}

/** Clears the notifications of a chat once it is open. */
export async function clearChatNotifications(chatId: number): Promise<void> {
  try {
    if (!isNative) {
      const registration = await navigator.serviceWorker?.getRegistration();
      const shown = (await registration?.getNotifications()) ?? [];
      for (const item of shown) if (Number(item.data?.chatId) === chatId) item.close();
      return;
    }
    const Notifications = getNotifications();
    if (!Notifications) return;
    for (const item of await Notifications.getPresentedNotificationsAsync()) {
      if (Number(item.request.content.data?.chatId) === chatId) {
        await Notifications.dismissNotificationAsync(item.request.identifier);
      }
    }
  } catch {
    // cosmetic only
  }
}
