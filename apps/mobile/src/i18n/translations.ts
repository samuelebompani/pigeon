// Aggregates the per-area dictionaries. Add or edit keys in the area files, not here.
import * as auth from './auth';
import * as chat from './chat';
import * as common from './common';
import * as games from './games';
import * as groups from './groups';
import * as home from './home';
import * as legal from './legal';
import * as nest from './nest';
import * as secret from './secret';
import * as settings from './settings';

export const areas = { common, auth, home, chat, groups, nest, games, secret, settings, legal };

export const it = {
  ...common.it, ...auth.it, ...home.it, ...chat.it, ...groups.it,
  ...nest.it, ...games.it, ...secret.it, ...settings.it, ...legal.it,
};

export type DictionaryKey = keyof typeof it;
/** `foo.bar` is usable when `foo.bar_one` and `foo.bar_other` exist; pass `{ count }`. */
export type PluralKey = DictionaryKey extends infer K ? (K extends `${infer Base}_other` ? Base : never) : never;
export type TranslationKey = DictionaryKey | PluralKey;

export const en: Record<DictionaryKey, string> = {
  ...common.en, ...auth.en, ...home.en, ...chat.en, ...groups.en,
  ...nest.en, ...games.en, ...secret.en, ...settings.en, ...legal.en,
};

export const dictionaries = { it, en };
