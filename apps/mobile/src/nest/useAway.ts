import { useEffect, useState } from 'react';
import type { NestPayload } from '@pigeon/shared';
import { useI18n } from '../i18n';
import { minutesLeft, shortDuration } from '../postcard/flight';

/** The app may have missed the landing, for example while it slept: then it asks. */
const LATE_MS = 15_000;

/**
 * Out with somebody's postcard: when it is back, in words. Null when the pigeon is in the nest.
 * Only the server decides that it has landed, so a clock that is wrong never brings it back early.
 */
export function useAway(nest: NestPayload | null | undefined, refresh: () => Promise<void>): { back: string } | null {
  const { t, locale } = useI18n();
  const until = nest?.pigeon?.status === 'active' ? nest.progress?.awayUntil ?? null : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return undefined;
    const look = () => {
      setNow(Date.now());
      if (Date.now() - Date.parse(until) > LATE_MS) void refresh();
    };
    look();
    const timer = setInterval(look, 20_000);
    return () => clearInterval(timer);
  }, [until, refresh]);
  if (!until) return null;
  const at = new Date(until);
  if (Number.isNaN(at.getTime()) || at.getTime() - now < 60_000) return { back: t('nest.awaySoon') };
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const left = shortDuration(minutesLeft({ arrivesAt: until, landed: false }, now) * 60);
  return { back: t(at.toDateString() === new Date(now).toDateString() ? 'nest.awayBack' : 'nest.awayBackTomorrow', { time, left }) };
}
