// Turns the list of messages into the rows on screen: who speaks, when a new day starts, which photos go together.
// Pure: tested without React Native.
import type { ChatMessage } from '../data/model';
import { dayKey } from '../format';

type RowMessage = Pick<ChatMessage,
  'key' | 'id' | 'userId' | 'authorKind' | 'createdAt' | 'media' | 'content' | 'replyToId' | 'deletedAt' | 'forwarded'>;

export type Row = {
  /** Key of the message; of the first one for an album. */
  key: string;
  /** Every message in this row, oldest first. More than one only in an album. */
  keys: string[];
  /** Set on the first row of a day: when that day is. */
  day: string | null;
  /** The "new messages" line goes above this row. */
  unread: boolean;
  /** First and last of a run by the same person in the same minute. */
  first: boolean;
  last: boolean;
};

const ALBUM_GAP_MS = 60_000;
export const ALBUM_MAX = 10;

const author = (m: RowMessage) => `${m.authorKind}:${m.userId ?? ''}`;
const minute = (m: RowMessage) => Math.floor(Date.parse(m.createdAt) / 60_000);
const isPicture = (m: RowMessage) => (m.media?.kind === 'image' || m.media?.kind === 'video') && !m.deletedAt;

/** Whether `next` joins the album that ends with `previous`. A caption or a quote starts a new one. */
function sameAlbum(previous: RowMessage, next: RowMessage): boolean {
  return isPicture(previous) && isPicture(next) && author(previous) === author(next) && !next.content && !next.replyToId
    && previous.forwarded === next.forwarded && dayKey(previous.createdAt) === dayKey(next.createdAt)
    && Date.parse(next.createdAt) - Date.parse(previous.createdAt) < ALBUM_GAP_MS;
}

const same = (a: Row, b: Row) =>
  a.key === b.key && a.day === b.day && a.unread === b.unread && a.first === b.first && a.last === b.last
  && a.keys.length === b.keys.length && a.keys.every((key, i) => key === b.keys[i]);

/**
 * Rows, oldest first. Pass the previous result: rows that did not change keep their identity, and so does the
 * whole list, so a reaction renders one bubble and nothing else.
 */
export function buildRows(messages: readonly RowMessage[], firstUnreadId: number | null, previous: readonly Row[] = []): Row[] {
  const groups: RowMessage[][] = [];
  for (const message of messages) {
    const open = groups[groups.length - 1];
    const joins = open && open.length < ALBUM_MAX && message.id !== firstUnreadId && sameAlbum(open[open.length - 1], message);
    if (joins) open.push(message);
    else groups.push([message]);
  }
  const known = new Map(previous.map((row) => [row.key, row]));
  const together = (a: RowMessage[] | undefined, b: RowMessage[] | undefined) => {
    if (!a || !b) return false;
    const [end, start] = [a[a.length - 1], b[0]];
    return start.authorKind === 'user' && author(end) === author(start) && minute(end) === minute(start) && start.id !== firstUnreadId;
  };
  const rows = groups.map((group, i): Row => {
    const [head] = group;
    const newDay = i === 0 || dayKey(groups[i - 1][0].createdAt) !== dayKey(head.createdAt);
    const row: Row = {
      key: head.key, keys: group.map((m) => m.key), day: newDay ? head.createdAt : null,
      unread: firstUnreadId !== null && head.id === firstUnreadId,
      first: !together(groups[i - 1], group), last: !together(group, groups[i + 1]),
    };
    const old = known.get(row.key);
    return old && same(old, row) ? old : row;
  });
  return rows.length === previous.length && rows.every((row, i) => row === previous[i]) ? (previous as Row[]) : rows;
}

// --- Pictures ------------------------------------------------------------------------------------

type Size = { width: number | null; height: number | null };
export type Tile = { x: number; y: number; width: number; height: number };

/** Size of a single photo in the chat: its own shape, within reason. */
export function photoSize({ width, height }: Size, maxWidth: number, maxHeight = maxWidth * 1.3): { width: number; height: number } {
  if (!width || !height) return { width: maxWidth, height: Math.round(maxWidth * 0.75) };
  const ratio = Math.max(0.5, Math.min(2.2, width / height));
  const w = Math.min(maxWidth, Math.round(maxHeight * ratio));
  return { width: w, height: Math.round(w / ratio) };
}

/** How the photos of an album share the space: rows of two or three, taller when there are few. */
export function albumLayout(count: number, width: number, gap = 3): { tiles: Tile[]; height: number } {
  const plan: Record<number, number[]> = {
    1: [1], 2: [2], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [3, 3], 7: [2, 2, 3], 8: [2, 3, 3], 9: [3, 3, 3], 10: [2, 2, 3, 3],
  };
  const lines = plan[Math.max(1, Math.min(10, count))];
  const tiles: Tile[] = [];
  let y = 0;
  for (const columns of lines) {
    const w = (width - gap * (columns - 1)) / columns;
    const h = Math.round(columns === 1 ? width * 0.62 : columns === 2 && lines.length === 1 ? w * 1.2 : w);
    for (let column = 0; column < columns; column++) {
      tiles.push({ x: Math.round(column * (w + gap)), y, width: Math.round(w), height: h });
    }
    y += h + gap;
  }
  return { tiles, height: y - gap };
}

// --- Small things ----------------------------------------------------------------------------------

/** "850 B", "1,2 MB". */
export function formatBytes(bytes: number, locale: string): string {
  if (bytes < 1000) return `${bytes} B`;
  const [value, unit] = bytes < 1e6 ? [bytes / 1000, 'kB'] : [bytes / 1e6, 'MB'];
  const text = value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${locale === 'it' ? text.replace('.', ',') : text} ${unit}`;
}

/** "3 h 20 min", "12 min", "40 s": time left, rounded so that it never says zero. */
export function formatLeft(ms: number, locale = 'it'): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.ceil(hours / 24)} ${locale === 'it' ? 'g' : 'd'}`;
}

/** Bars of a voice note. The server keeps no loudness data, so the shape is made up, but always the same. */
export function waveform(seed: number, bars: number): number[] {
  let state = (Math.abs(seed) * 2654435761 + 12345) >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return Array.from({ length: bars }, (_, i) => {
    const phrase = 0.45 + 0.55 * Math.abs(Math.sin((i / bars) * Math.PI * (2 + (Math.abs(seed) % 3)) + 0.6));
    return Math.max(0.14, Math.min(1, phrase * (0.35 + next() * 0.75)));
  });
}

/** False for messages kept from before the server said who reacted. */
export const knowsReactors = (message: Pick<ChatMessage, 'reactions'>): boolean =>
  message.reactions.length > 0 && message.reactions.every((r) => r.userIds !== undefined);
