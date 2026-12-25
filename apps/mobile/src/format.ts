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

const WEEKDAYS: Record<Locale, string[]> = {
  it: ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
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
  if (diffDays > 1 && diffDays < 7) return WEEKDAYS[locale][d.getDay()];
  return shortDate(d, locale);
}

function shortDate(d: Date, locale: Locale): string {
  const base = `${d.getDate()} ${MONTHS[locale][d.getMonth()]}`;
  return d.getFullYear() === new Date().getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** Compact timestamp for lists: time today, "Yesterday", the day of the week, otherwise short date. */
export function formatListTime(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400_000);
  if (diffDays <= 0) return formatTime(iso);
  if (diffDays === 1) return locale === 'it' ? 'Ieri' : 'Yesterday';
  if (diffDays < 7) return WEEKDAYS[locale][d.getDay()];
  return shortDate(d, locale);
}

/** "0:07" / "1:23" for voice note durations. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad(seconds)}`;
}

/** Goes in the middle of a sentence ("last seen :when"): "adesso", "alle 14:05", "ieri" or a short date. */
export function formatLastSeen(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Date.now() - d.getTime() < 60_000) return locale === 'it' ? 'adesso' : 'now';
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400_000);
  if (diffDays <= 0) return `${locale === 'it' ? 'alle' : 'at'} ${formatTime(iso)}`;
  if (diffDays === 1) return locale === 'it' ? 'ieri' : 'yesterday';
  return shortDate(d, locale);
}
