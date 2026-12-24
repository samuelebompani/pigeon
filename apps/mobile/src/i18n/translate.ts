import type { Locale } from '@pigeon/shared';
import { dictionaries } from './translations';

export type TranslationVars = Record<string, string | number>;

/** Finds the raw text, preferring the plural form when a numeric `count` is given. */
export function lookup(locale: Locale, key: string, count?: number): string | null {
  for (const table of [dictionaries[locale], dictionaries.it] as Array<Record<string, string>>) {
    if (count !== undefined) {
      const plural = table[`${key}_${count === 1 ? 'one' : 'other'}`];
      if (plural !== undefined) return plural;
    }
    if (table[key] !== undefined) return table[key];
  }
  return null;
}

/** Fills `:name` placeholders in one pass, so user content is never re-interpreted. */
export function translate(locale: Locale, key: string, vars?: TranslationVars): string {
  const count = typeof vars?.count === 'number' ? vars.count : undefined;
  const text = lookup(locale, key, count) ?? key;
  if (!vars) return text;
  return text.replace(/:([a-zA-Z]+)/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
}
