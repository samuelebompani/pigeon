import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { createBackLayers } from './back-layers';

let layers: ReturnType<typeof createBackLayers> | null = null;

/**
 * Web: the browser's Back button calls `onClose` while `visible`, instead of leaving the screen. The layer opened last
 * goes first. Sheet, Menu and Dialog do this themselves; use it for your own <Modal> or full-screen overlay.
 * Phones: nothing to do, `onRequestClose` of <Modal> is the back button there.
 */
export function useBackCloses(visible: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return undefined;
    layers ??= createBackLayers(window);
    return layers.open(() => close.current());
  }, [visible]);
}
