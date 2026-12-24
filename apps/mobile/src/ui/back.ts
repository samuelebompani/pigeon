import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { createBackLayers } from './back-layers';

// At once and not with the first sheet: it must hear of Back before the router, which starts listening right after.
const layers = Platform.OS === 'web' && typeof window !== 'undefined' && window.history ? createBackLayers(window) : null;

/**
 * Web: the browser's Back button calls `onClose` while `visible`, instead of leaving the screen. The layer opened last
 * goes first. Sheet, Menu and Dialog do this themselves; use it for your own <Modal> or full-screen overlay.
 * Phones: nothing to do, `onRequestClose` of <Modal> is the back button there.
 */
export function useBackCloses(visible: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => (visible ? layers?.open(() => close.current()) : undefined), [visible]);
}

/** Web: Escape outside of a text field, for something open inside the page. Fields and dialogs hear it themselves. */
export function useEscape(active: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active || Platform.OS !== 'web') return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (event.target as Element | null)?.closest?.('input, textarea') || document.querySelector('[aria-modal="true"]')) return;
      close.current();
    };
    // Before a dialog on top closes itself, or the same key would close two things.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active]);
}
