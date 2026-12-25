import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// SecureStore on native (Keychain / Keystore), localStorage on web.
// Keys only use letters, digits, dots and dashes (SecureStore requirement).
export const storage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    }
    // The Keystore may fail for a moment while the phone starts: giving up at once would look like being signed out.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await SecureStore.getItemAsync(key);
      } catch {
        // try again
      }
    }
    return null;
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // private mode / storage full: session simply won't persist
      }
      return;
    }
    try {
      await SecureStore.setItemAsync(key, value);
    } catch {
      // ignore
    }
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return;
    }
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore
    }
  },
};
