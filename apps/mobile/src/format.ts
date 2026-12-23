import type { Locale } from '@pigeon/shared';

// Tiny date formatting helpers that work on Hermes and the web without pulling in a date library.

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const MONTHS: Record<Locale, string[]> = {
  it: ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function formatDay(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const today = startOfDay(new Date());
  const day = startOfDay(d);
  const diffDays = Math.round((today - day) / 86400_000);
  if (diffDays === 0) return locale === 'it' ? 'Oggi' : 'Today';
  if (diffDays === 1) return locale === 'it' ? 'Ieri' : 'Yesterday';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const base = `${d.getDate()} ${MONTHS[locale][d.getMonth()]}`;
  return sameYear ? base : `${base} ${d.getFullYear()}`;
}

/** Compact timestamp for lists: time today, "Yesterday", otherwise short date. */
export function formatListTime(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400_000);
  if (diffDays <= 0) return formatTime(iso);
  if (diffDays === 1) return locale === 'it' ? 'Ieri' : 'Yesterday';
  return `${d.getDate()} ${MONTHS[locale][d.getMonth()]}`;
}

/** "0:07" / "1:23" for voice note durations. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad(seconds)}`;
}

/** Presence label: "adesso", the time, or a short date for older activity. */
export function formatLastSeen(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Date.now() - d.getTime() < 60_000) return locale === 'it' ? 'adesso' : 'now';
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400_000);
  if (diffDays <= 0) return formatTime(iso);
  if (diffDays === 1) return locale === 'it' ? 'Ieri' : 'Yesterday';
  return `${d.getDate()} ${MONTHS[locale][d.getMonth()]}`;
}
