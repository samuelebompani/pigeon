import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { APP_URL } from './config';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export type ShareOutcome = 'shared' | 'dismissed' | 'copied';

export function inviteMessage(t: Translate, username: string): string {
  return t('profile.shareMessage', { username, url: APP_URL });
}

export async function copyInvite(message: string): Promise<void> {
  await Clipboard.setStringAsync(message);
}

/**
 * Opens the native share sheet. On browsers without Web Share support
 * (most desktop browsers) it copies the invite to the clipboard instead.
 */
export async function shareInvite(message: string, title: string): Promise<ShareOutcome> {
  try {
    const result = await Share.share({ message, title });
    if (result.action === Share.dismissedAction) return 'dismissed';
    return 'shared';
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') return 'dismissed';
    if (Platform.OS === 'web') {
      await Clipboard.setStringAsync(message);
      return 'copied';
    }
    throw err;
  }
}
