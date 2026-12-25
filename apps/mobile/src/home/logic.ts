// Pure rules of the chat list, kept apart from the screens so they can be tested.
import type { ConversationV2, MessageHitV2, MessageV2, PigeonState } from '@pigeon/shared';
import { USERNAME_PATTERN } from '@pigeon/shared';
import { chatTitle } from '../data/model';

export const FILTERS = ['all', 'unread', 'groups', 'archived'] as const;
export type ChatFilter = (typeof FILTERS)[number];

export function filterChats(chats: ConversationV2[], filter: ChatFilter): ConversationV2[] {
  const toRead = (c: ConversationV2) => c.unread > 0 || Boolean(c.settings.markedUnread);
  switch (filter) {
    case 'all': return chats.filter((c) => !c.settings.archived);
    case 'unread': return chats.filter((c) => !c.settings.archived && toRead(c));
    case 'groups': return chats.filter((c) => !c.settings.archived && c.kind === 'group');
    case 'archived': return chats.filter((c) => c.settings.archived);
  }
}

/** Lower case without accents: "José" is found by "jose". */
export const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Chats whose title, username or pigeon contains the text. */
export function matchChats(chats: ConversationV2[], query: string): ConversationV2[] {
  const wanted = fold(query.trim().replace(/^@/, ''));
  if (!wanted) return [];
  return chats.filter((c) =>
    [chatTitle(c), c.partner?.username ?? '', c.pigeon?.status === 'active' ? c.pigeon.name ?? '' : '']
      .some((name) => fold(name).includes(wanted)));
}

/** Unread messages that mention me, as far as this device has them. */
export function isMentioned(
  messages: ReadonlyArray<Pick<MessageV2, 'userId' | 'mentions' | 'authorKind'>>, unread: number, myId: number,
): boolean {
  let left = unread;
  for (let i = messages.length - 1; i >= 0 && left > 0; i--) {
    const message = messages[i];
    if (message.userId === myId || message.authorKind === 'system') continue;
    if (message.mentions?.includes(myId)) return true;
    left -= 1;
  }
  return false;
}

export type Mood = 'away' | 'pending' | 'sleepy' | 'hungry' | 'happy' | 'calm';
type Pose = 'fly' | 'sleep' | 'peck' | 'happy' | 'coo' | 'dance' | 'read' | 'hop' | 'idle';

const CALM_POSES: Record<string, Pose> = { affectionate: 'coo', chaotic: 'dance', lazy: 'read', dramatic: 'hop', grumpy: 'idle' };

/** What the little pigeon next to a chat is up to. Hungry only means looking for crumbs: it never guilt-trips. */
export function pigeonMood(
  pigeon: Pick<PigeonState, 'status' | 'hunger' | 'personality'> | null, hour: number, away = false,
): { mood: Mood; pose: Pose } | null {
  if (!pigeon) return null;
  if (pigeon.status === 'pending') return { mood: 'pending', pose: 'idle' };
  if (away) return { mood: 'away', pose: 'fly' };
  if (pigeon.hunger >= 70) return { mood: 'hungry', pose: 'peck' };
  if (hour >= 23 || hour < 7) return { mood: 'sleepy', pose: 'sleep' };
  if (pigeon.hunger <= 20) return { mood: 'happy', pose: 'happy' };
  return { mood: 'calm', pose: CALM_POSES[pigeon.personality ?? ''] ?? 'idle' };
}

export type PreviewIcon = 'camera' | 'videocam' | 'document-text' | 'mic' | 'stats-chart' | 'mail' | 'happy' | 'ban' | null;

/** Small icon in front of the preview of anything that is not plain text. */
export function previewIcon(message: Pick<MessageV2, 'deletedAt' | 'media' | 'voice' | 'poll' | 'postcard' | 'sticker'>): PreviewIcon {
  if (message.deletedAt) return 'ban';
  if (message.voice) return 'mic';
  if (message.poll) return 'stats-chart';
  if (message.postcard) return 'mail';
  if (message.sticker) return 'happy';
  if (message.media) return message.media.kind === 'image' ? 'camera' : message.media.kind === 'video' ? 'videocam' : 'document-text';
  return null;
}

/** Never-ending mute. The server wants a real date. */
export const MUTE_FOREVER = new Date('2999-12-31T00:00:00.000Z');
export function muteUntil(choice: 'hour' | 'eight' | 'week' | 'always', now = Date.now()): Date {
  if (choice === 'always') return MUTE_FOREVER;
  return new Date(now + { hour: 1, eight: 8, week: 24 * 7 }[choice] * 3600_000);
}

/** What waits in the sealed letters. Counts only: no name and no text ever leaves those screens. */
export function sealedNews(chats: ReadonlyArray<{ status: string; unread: number }>): { letters: number; requests: number } {
  return {
    letters: chats.reduce((sum, c) => sum + (c.status === 'open' ? c.unread : 0), 0),
    requests: chats.filter((c) => c.status === 'incoming').length,
  };
}

export type Lookup = { kind: 'person'; username: string } | { kind: 'invite'; code: string } | null;

/** Understands what people paste: "anna", "@anna", a personal link or a group link. */
export function parseLookup(text: string): Lookup {
  const value = text.trim();
  const link = /\/invite\/([^/?#\s]+)/.exec(value);
  let code = link?.[1] ?? '';
  try {
    code = decodeURIComponent(code);
  } catch {
    // keep it as it is
  }
  if (code && !code.startsWith('@')) return /^[\w-]+$/.test(code) ? { kind: 'invite', code } : null;
  const username = (code || value).replace(/^@/, '');
  return USERNAME_PATTERN.test(username) ? { kind: 'person', username } : null;
}

/** Splits a text around the first match, moving the window so the match is visible on one or two lines. */
export function snippet(text: string, query: string, before = 28): { head: string; match: string; tail: string } {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  if (at < 0 || !query.trim()) return { head: flat, match: '', tail: '' };
  let start = Math.max(0, at - before);
  if (start > 0) {
    const space = flat.indexOf(' ', start);
    if (space >= 0 && space < at) start = space + 1;
  }
  const end = at + query.trim().length;
  return { head: (start > 0 ? '…' : '') + flat.slice(start, at), match: flat.slice(at, end), tail: flat.slice(end) };
}

/** Only hits and bookmarks of chats this client can title. Older servers leave out `kind`. */
export function hitKey(hit: Pick<MessageHitV2, 'chatId' | 'message'>): string {
  return `${hit.chatId}-${hit.message.id}`;
}
