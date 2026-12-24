// Entry point for styling. New code: useTheme() and makeStyles(). `colors` and `shadow` are the light
// theme only and exist for screens that have not moved yet.
import { lightColors, themes } from './palette';

export { fonts, radius, space, HIT, themes } from './palette';
export type { Scheme, Theme, ThemeColors } from './palette';
export { ThemeProvider, makeStyles, useTheme, useThemePreference } from './theme-provider';

/** @deprecated light theme only: use useTheme().colors or makeStyles(). */
export const colors = lightColors;
/** @deprecated light theme only: use useTheme().shadow or makeStyles(). */
export const shadow = themes.light.shadow;

// Representative swatch colours for Pip's plumage (see PIP_COLORS in @pigeon/shared).
export const PIGEON_COLOR_SWATCH: Record<string, string> = {
  grigio: '#8e99b4',
  bianco: '#e6e9f1',
  nero: '#3b3e50',
  marrone: '#94644e',
  crema: '#dfc8a5',
  rosa: '#e693af',
  azzurro: '#77adda',
  menta: '#7ac0a0',
  lilla: '#9f89cf',
};

export const PIGEON_EYE_SWATCH: Record<string, string> = {
  arancio: '#EE9C3C',
  giallo: '#FFD02E',
  verde: '#3FBF6B',
  azzurro: '#35A7F0',
  blu: '#3B5BDB',
  viola: '#9B5DE5',
  rosa: '#F0609E',
  rosso: '#E03E3E',
  nocciola: '#A5663A',
};

