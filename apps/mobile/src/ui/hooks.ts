import { useEffect, useState } from 'react';
import { AccessibilityInfo, Keyboard, Platform, useWindowDimensions } from 'react-native';

export const NATIVE_DRIVER = Platform.OS !== 'web';
const WIDE = 900;

/** True on web windows with room for the chat list next to the chat. */
export function useWide(): boolean {
  return useWindowDimensions().width >= WIDE && Platform.OS === 'web';
}

/** The person asked for less movement: show the end state instead of animating. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) : false);
  useEffect(() => {
    if (Platform.OS === 'web') {
      // Not AccessibilityInfo: in a browser it never lets go of its listeners.
      const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      const follow = () => setReduced(media.matches);
      media?.addEventListener?.('change', follow);
      return () => media?.removeEventListener?.('change', follow);
    }
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(Boolean(value));
    }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      sub?.remove();
    };
  }, []);
  return reduced;
}

/** Phones: whether the keyboard is up. It covers the home indicator, so the bottom inset is not needed then. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setVisible(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

/**
 * Mobile browsers: height taken by the on-screen keyboard. iOS Safari lays it over the page without resizing
 * anything, so the page has to make room by itself.
 */
export function useWebKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    // iOS Safari may scroll the page up over the status bar when its keyboard opens; Android Chrome must be
    // left alone: it pans the visual viewport to keep the focused field in sight, and forcing the window back
    // to the top moves that field behind the keyboard, which closes it.
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const measure = () => {
      // Pinch zoom also shrinks the visual viewport; that is not a keyboard.
      const hidden = viewport.scale > 1.05 ? 0 : window.innerHeight - viewport.height;
      const next = hidden > 100 ? Math.round(hidden) : 0;
      setInset(next);
      if (next > 0 && ios) window.scrollTo(0, 0);
    };
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, []);
  return inset;
}
