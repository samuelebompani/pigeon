import { POSTCARD_FLIGHTS_S, type Postcard } from '@pigeon/shared';

export type FlightSeconds = (typeof POSTCARD_FLIGHTS_S)[number];

const time = (value: string | null | undefined): number => (value ? Date.parse(value) : Number.NaN);

/** How far the pigeon is, from 0 (take-off) to 1 (landed). A clock that is a little wrong never gives a strange number. */
export function flightProgress(card: Pick<Postcard, 'departsAt' | 'arrivesAt' | 'landed'>, now: number = Date.now()): number {
  if (card.landed) return 1;
  const from = time(card.departsAt);
  const to = time(card.arrivesAt);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0;
  // 1 means landed, and only the server decides that.
  return Math.max(0, Math.min(0.99, (now - from) / (to - from)));
}

/** Whole minutes left, at least 1 while it flies. */
export function minutesLeft(card: Pick<Postcard, 'arrivesAt' | 'landed'>, now: number = Date.now()): number {
  if (card.landed) return 0;
  const to = time(card.arrivesAt);
  return Number.isFinite(to) ? Math.max(1, Math.ceil((to - now) / 60_000)) : 1;
}

/** "10 min", "1 h": the same in both languages. */
export function shortDuration(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return minutes > 0 && hours < 3 ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** Postmark date, for example "24.12.26". Empty for a date that makes no sense. */
export function postmarkDate(value: string | number | null | undefined): string {
  const date = new Date(value ?? Number.NaN);
  if (Number.isNaN(date.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${two(date.getFullYear() % 100)}`;
}
