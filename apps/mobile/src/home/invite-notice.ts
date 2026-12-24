import type { TranslationKey } from '../i18n/translations';
import { pendingInvite } from '../navigation';
import { parseLookup } from './logic';

/** What the sign-up page can say about an invite from its address alone: the server does not name groups or people to strangers. */
export function inviteNotice(t: (key: TranslationKey, params?: Record<string, string | number>) => string): string | null {
  const path = pendingInvite();
  if (!path) return null;
  const invite = parseLookup(path);
  return invite?.kind === 'person' ? t('auth.invited.person', { username: invite.username }) : t('auth.invited.group');
}
