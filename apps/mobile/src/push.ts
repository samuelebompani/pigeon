import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { api } from './api';
import { storage } from './storage';

// The Expo push token of this device (native only). Stored so we can remove it
// from the server on logout / account deletion and re-register it after login.
const PUSH_TOKEN_KEY = 'pigeon.pushToken';
// Whether we already asked for notification permission automatically, so we
// don't nag the user again on every launch.
const PUSH_PROMPTED_KEY = 'pigeon.pushPrompted';
const ANDROID_CHANNEL_ID = 'default';

export type PushEnableResult = 'enabled' | 'denied' | 'unavailable';

function isNative(): boolean {
  return Platform.OS !== 'web';
}

function projectId(): string | null {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ??
    null
  );
}

/** High-importance channel so heads-up notifications actually pop up on Android. */
export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Pigeon',
    description: 'Nuovi messaggi e versi dei piccioni',
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#4a6b83',
    sound: 'default',
    showBadge: true,
    enableVibrate: true,
    enableLights: true,
  });
}

export async function getStoredPushToken(): Promise<string | null> {
  if (!isNative()) return null;
  return storage.get(PUSH_TOKEN_KEY);
}

/** Stores the device token and binds it to the currently logged-in user on the server. */
export async function savePushToken(token: string): Promise<void> {
  if (!isNative()) return;
  await storage.set(PUSH_TOKEN_KEY, token);
  await api('/api/push/token', { method: 'POST', body: { token, platform: Platform.OS } });
}

/** Unbinds this device's token from the current user (call before logging out or deleting the account). */
export async function unregisterPush(): Promise<void> {
  if (!isNative()) return;
  const token = await getStoredPushToken();
  await storage.remove(PUSH_TOKEN_KEY);
  if (!token) return;
  try {
    await api('/api/push/token', { method: 'DELETE', body: { token } });
  } catch {
    // the session may already be gone; the token row is harmless in that case
  }
}

/** Obtains the Expo push token (permission must already be granted) and registers it. */
export async function registerPushToken(): Promise<string | null> {
  if (!isNative() || !Device.isDevice) return null;
  const id = projectId();
  if (!id) return null;
  await ensureAndroidChannel();
  const permission = await Notifications.getPermissionsAsync();
  if (permission.status !== 'granted') return null;
  const token = await Notifications.getExpoPushTokenAsync({ projectId: id });
  await savePushToken(token.data);
  return token.data;
}

/**
 * On login/startup: if permission is already granted, re-bind (or fetch) the
 * push token for this session. With promptIfNeeded, ask once for permission
 * (like a chat app does after onboarding) instead of waiting for a profile tap.
 */
export async function syncPushRegistration(opts: { promptIfNeeded?: boolean } = {}): Promise<void> {
  if (!isNative()) return;
  try {
    await ensureAndroidChannel();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.status === 'granted') {
      await registerPushToken();
      return;
    }
    if (!opts.promptIfNeeded || !permission.canAskAgain) return;
    if ((await storage.get(PUSH_PROMPTED_KEY)) === '1') return;
    await storage.set(PUSH_PROMPTED_KEY, '1');
    const requested = await Notifications.requestPermissionsAsync();
    if (requested.status === 'granted') {
      await registerPushToken();
    }
  } catch (err) {
    // Best-effort: Expo Go, simulators and devices without Google Play services throw here.
    console.warn('[push] registration skipped:', (err as Error).message);
  }
}

/** Manual "Enable push notifications" tap in Profile. */
export async function enablePushOnDevice(): Promise<PushEnableResult> {
  if (!isNative() || !Device.isDevice) return 'unavailable';
  if (!projectId()) return 'unavailable';
  try {
    await ensureAndroidChannel();
  } catch {
    // The channel is optional on older Android versions; keep going.
  }
  let permission = await Notifications.getPermissionsAsync();
  if (permission.status !== 'granted') {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (permission.status !== 'granted') return 'denied';
  const token = await Notifications.getExpoPushTokenAsync({ projectId: projectId() as string });
  await savePushToken(token.data);
  return 'enabled';
}

// FCM/APNs can rotate the native device token: fetch a fresh Expo token when it happens.
let tokenListener: { remove: () => void } | null = null;
function ensureTokenListener(): void {
  if (!isNative() || tokenListener) return;
  try {
    tokenListener = Notifications.addPushTokenListener(() => {
      void registerPushToken().catch(() => undefined);
    });
  } catch {
    tokenListener = null;
  }
}

ensureTokenListener();
