import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';
import type { ThemePreference } from '@pigeon/shared';
import { themes, type Theme } from './palette';
import { storage } from './storage';

const THEME_KEY = 'pigeon.theme';

type ThemeValue = { theme: Theme; preference: ThemePreference; setPreference: (next: ThemePreference) => void;
  /** Takes the account's choice on a device that has none of its own yet. */
  adoptPreference: (next: ThemePreference | undefined) => void;
};

const ThemeContext = createContext<ThemeValue>({
  theme: themes.light, preference: 'system', setPreference: () => undefined, adoptPreference: () => undefined,
});

function isPreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Web storage is synchronous: reading it here avoids a flash of the wrong theme. */
function initialPreference(): ThemePreference {
  if (Platform.OS !== 'web') return 'system';
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isPreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    void storage.get(THEME_KEY).then((stored) => {
      if (active && isPreference(stored)) setPreferenceState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void storage.set(THEME_KEY, next);
  }, []);

  const adoptPreference = useCallback((next: ThemePreference | undefined) => {
    if (!isPreference(next)) return;
    void storage.get(THEME_KEY).then((stored) => {
      if (!isPreference(stored)) setPreference(next);
    });
  }, [setPreference]);

  const scheme = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const theme = themes[scheme];

  // The page around the app (overscroll, browser bar, form controls) follows too.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', theme.scheme);
    document.documentElement.style.colorScheme = theme.scheme;
    document.documentElement.style.backgroundColor = theme.colors.bg;
    document.body.style.backgroundColor = theme.colors.bg;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.removeAttribute('media');
      meta.setAttribute('content', theme.colors.bg);
    });
  }, [theme]);

  const value = useMemo(() => ({ theme, preference, setPreference, adoptPreference }), [theme, preference, setPreference, adoptPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext).theme;
}

/** The choice stored on this device. Screens should go through useSettings(). */
export function useThemePreference(): Pick<ThemeValue, 'preference' | 'setPreference' | 'adoptPreference'> {
  return useContext(ThemeContext);
}

type NamedStyles<T> = { [K in keyof T]: ViewStyle | TextStyle | ImageStyle };

/**
 * Theme-aware StyleSheet.create. Call it at module level; it returns a hook.
 * Styles are built once per scheme, not per render.
 */
export function makeStyles<T extends NamedStyles<T> | NamedStyles<any>>(
  factory: (theme: Theme) => T & NamedStyles<any>,
): () => T {
  const cache = new Map<Theme, T>();
  return function useStyles() {
    const theme = useTheme();
    let styles = cache.get(theme);
    if (!styles) {
      styles = StyleSheet.create(factory(theme) as never) as T;
      cache.set(theme, styles);
    }
    return styles;
  };
}
