import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { api } from './api';
import { storage } from './storage';

// The Expo push token of this device (native only). Stored so we can remove it
// from the server on logout / account deletion and re-register it after login.
const PUSH_TOKEN_KEY = 'pigeon.pushToken';

export async function getStoredPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  return storage.get(PUSH_TOKEN_KEY);
}

/** Stores the device token and binds it to the currently logged-in user on the server. */
export async function savePushToken(token: string): Promise<void> {
  if (Platform.OS === 'web') return;
  await storage.set(PUSH_TOKEN_KEY, token);
  await api('/api/push/token', { method: 'POST', body: { token, platform: Platform.OS } });
}

/** Unbinds this device's token from the current user (call before logging out or deleting the account). */
export async function unregisterPush(): Promise<void> {
  if (Platform.OS === 'web') return;
  const token = await getStoredPushToken();
  await storage.remove(PUSH_TOKEN_KEY);
  if (!token) return;
  try {
    await api('/api/push/token', { method: 'DELETE', body: { token } });
  } catch {
    // the session may already be gone; the token row is harmless in that case
  }
}

/** On login/startup, re-bind a previously enabled token to the current account if permission is still granted. */
export async function syncPushRegistration(): Promise<void> {
  if (Platform.OS === 'web') return;
  const token = await getStoredPushToken();
  if (!token) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted') {
      await storage.remove(PUSH_TOKEN_KEY);
      return;
    }
    await api('/api/push/token', { method: 'POST', body: { token, platform: Platform.OS } });
  } catch {
    // best effort: retried on next app start
  }
}
