import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { LOCALES, type Locale } from '@pigeon/shared';
import { storage } from '../storage';
import { dictionaries, type TranslationKey } from './translations';

const LANG_KEY = 'pigeon.lang';

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey | string, vars?: Record<string, string | number>) => string;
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
    let active = true;
    (async () => {
      if (isLocale(userLocale)) {
        setLocaleState(userLocale);
        return;
      }
      const stored = await storage.get(LANG_KEY);
      if (active && isLocale(stored)) setLocaleState(stored);
    })();
    return () => {
      active = false;
    };
  }, [userLocale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      void storage.set(LANG_KEY, next);
      onUserLocaleChange?.(next);
    },
    [onUserLocaleChange],
  );

  const t = useCallback(
    (key: TranslationKey | string, vars?: Record<string, string | number>) => {
      const table = dictionaries[locale] as Record<string, string>;
      let text = table[key] ?? (dictionaries.it as Record<string, string>)[key] ?? key;
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          // Replacer function: avoids `$&` / `$'` in user content being interpreted as patterns.
          text = text.replace(new RegExp(`:${name}\\b`, 'g'), () => String(value));
        }
      }
      return text;
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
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
      if (code) {
        const key = `error.${code}`;
        const table = dictionaries[locale] as Record<string, string>;
        if (table[key]) return table[key];
      }
      if (err instanceof Error && err.message && err.message !== code) {
        if ((err as { code?: string }).code === 'common.network') return t('error.common.network');
        return err.message;
      }
      return t('common.error');
    },
    [t, locale],
  );
}
