// What a secret chat screen shows, decided without React. No text of a letter ever passes through here.
import type { SecretChatStatus, SecretChatView } from '../secret/manager';

/** The other person controls the time inside a letter: anything strange becomes an empty string, never a crash. */
export function safeIso(ms: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const year = date.getFullYear();
  return Number.isNaN(year) || year < 2000 || year > 9999 ? '' : date.toISOString();
}

export type Trust = 'verified' | 'renamed' | 'unverified' | 'changed';
export function trustOf(chat: Pick<SecretChatView, 'verified' | 'renamedSinceVerified' | 'keysChanged'>): Trust {
  if (chat.keysChanged) return 'changed';
  if (!chat.verified) return 'unverified';
  return chat.renamedSinceVerified ? 'renamed' : 'verified';
}

/** Old and new name for "verified as X, now called Y". When both read the same, the usernames tell them apart. */
export function renamedNames(chat: Pick<SecretChatView, 'verifiedAs' | 'partner'>): { old: string; now: string } {
  const now = chat.partner.displayName || chat.partner.username;
  const old = chat.verifiedAs?.name ?? '';
  return old === now ? { old: `@${chat.verifiedAs?.username ?? ''}`, now: `@${chat.partner.username}` } : { old, now };
}

export type Group = 'incoming' | 'open' | 'waiting' | 'other';
const GROUP: Record<SecretChatStatus, Group> = {
  incoming: 'incoming', open: 'open', outgoing: 'waiting', unavailable: 'open', elsewhere: 'other', lost: 'other', closed: 'other',
};
const ORDER: readonly Group[] = ['incoming', 'open', 'waiting', 'other'];

/** The list, by what needs attention first; inside a group the latest letter comes first. */
export function groupChats(chats: readonly SecretChatView[]): Array<{ group: Group; chats: SecretChatView[] }> {
  const when = (chat: SecretChatView) => chat.last?.arrivedAt ?? (Date.parse(chat.createdAt) || 0);
  return ORDER.map((group) => ({ group, chats: chats.filter((c) => GROUP[c.status] === group).sort((a, b) => when(b) - when(a)) }))
    .filter((entry) => entry.chats.length > 0);
}

/** Waiting for them, but the key that came back is one nobody honest would send: it will never open. */
export const isRefused = (chat: Pick<SecretChatView, 'status' | 'keysChanged'>): boolean => chat.status === 'outgoing' && chat.keysChanged;

/** Whether blocking this person destroys letters: any chat that is not closed, on this device or another. */
export const hasLetters = (chats: ReadonlyArray<Pick<SecretChatView, 'status' | 'partner'>>, personId: number | undefined): boolean =>
  chats.some((chat) => chat.partner.id === personId && isLive(chat.status));

/** A chat that stands in the way of a new one with the same person. */
export const isLive = (status: SecretChatStatus): boolean => status !== 'closed';
