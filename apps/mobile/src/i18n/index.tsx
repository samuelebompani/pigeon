import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { LOCALES, type Locale } from '@pigeon/shared';
import { storage } from '../storage';
import { lookup, translate, type TranslationVars } from './translate';
import type { TranslationKey } from './translations';

export type { TranslationKey } from './translations';
export type { TranslationVars } from './translate';

export const LANG_KEY = 'pigeon.lang';

/** Key families whose last part comes from the server, so TypeScript cannot check it. */
type DynamicKey = `${'sticker' | 'pip' | 'disappearing' | 'report.reason' | 'pigeon.stage' | 'pigeon.personality' | 'pigeon.trait' | 'pigeon.styleZone' | 'error'}.${string}`;

export type Translate = (key: TranslationKey | DynamicKey, vars?: TranslationVars) => string;

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Typed keys. Pass `{ count }` to pick the `_one` / `_other` form. */
  t: Translate;
  /** For keys built from server data (sticker names, error codes...). Unknown keys come back as they are. */
  tx: (key: string, vars?: TranslationVars) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function I18nProvider({
  userLocale,
  onUserLocaleChange,
  children,
}: {
  userLocale?: Locale | null;
  onUserLocaleChange?: (locale: Locale) => void;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>('it');

  useEffect(() => {
    if (isLocale(userLocale)) {
      setLocaleState(userLocale);
      // Remembered so the login screen keeps the language after signing out.
      void storage.set(LANG_KEY, userLocale);
      return;
    }
    let active = true;
    void storage.get(LANG_KEY).then((stored) => {
      if (active && isLocale(stored)) setLocaleState(stored);
    });
    return () => {
      active = false;
    };
  }, [userLocale]);

  // Screen readers choose the voice from it, and browsers whether to offer a translation.
  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      void storage.set(LANG_KEY, next);
      onUserLocaleChange?.(next);
    },
    [onUserLocaleChange],
  );

  const value = useMemo<I18nValue>(() => {
    const tx = (key: string, vars?: TranslationVars) => translate(locale, key, vars);
    return { locale, setLocale, t: tx, tx };
  }, [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

/** Translate an API error code, falling back to the server message. */
export function useErrorText() {
  const { t, locale } = useI18n();
  return useCallback(
    (err: unknown): string => {
      const code = (err as { code?: string } | null)?.code;
      const known = code ? lookup(locale, `error.${code}`) : null;
      if (known) return known;
      // Only the API's own messages are fit for people; anything else is a programming error.
      if (err instanceof Error && err.name === 'ApiRequestError' && err.message) return err.message;
      return t('common.error');
    },
    [t, locale],
  );
}
