import { Platform, Share } from 'react-native';
import { APP_URL } from './config';
import type { Translate } from './i18n';
import { getClipboard } from './native-modules';

export type ShareOutcome = 'shared' | 'dismissed' | 'copied';

export function inviteMessage(t: Translate, username: string): string {
  return t('profile.shareMessage', { username, url: APP_URL });
}

export async function copyText(text: string): Promise<void> {
  const Clipboard = getClipboard();
  if (!Clipboard) throw new Error('Clipboard is not available');
  await Clipboard.setStringAsync(text);
}

export const copyInvite = copyText;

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
      await copyText(message);
      return 'copied';
    }
    throw err;
  }
}
