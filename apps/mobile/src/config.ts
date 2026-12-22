import { Platform } from 'react-native';

function defaultApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    const scheme = window.location.protocol === 'https:' ? 'https' : 'http';
    return `${scheme}://${host}:4000`;
  }
  // Android emulators reach the host machine through 10.0.2.2.
  if (Platform.OS === 'android') return 'http://10.0.2.2:4000';
  return 'http://localhost:4000';
}

export const API_URL = defaultApiUrl().replace(/\/+$/, '');
export const WS_URL = `${API_URL.replace(/^http/, 'ws')}/ws`;

function defaultAppUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_APP_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  // In production the web app is served from the same origin as the API.
  return API_URL;
}

/** Public URL of the web app, used for invite links. */
export const APP_URL = defaultAppUrl();
