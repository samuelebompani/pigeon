import { useEffect, useRef } from 'react';
import { BackHandler, Keyboard, Platform } from 'react-native';

/** Closes the keyboard if it is open. Back must do only this then, on every screen and in every sheet. */
export function closedKeyboard(): boolean {
  if (Platform.OS === 'web' || !Keyboard.isVisible()) return false;
  Keyboard.dismiss();
  return true;
}

/** Android: the back button calls `run` instead of leaving the screen, after the keyboard is closed. */
export function onHardwareBack(run: () => void): () => void {
  if (Platform.OS !== 'android') return () => undefined;
  const sub = BackHandler.addEventListener('hardwareBackPress', () => {
    if (!closedKeyboard()) run();
    return true;
  });
  return () => sub.remove();
}

export function useHardwareBack(active: boolean, run: () => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => (active ? onHardwareBack(() => latest.current()) : undefined), [active]);
}

/**
 * Android normally closes the keyboard on Back without telling the app, but not with every keyboard and gesture: then
 * the press reaches the app and would leave the screen. Listens only while the keyboard is up, so it is asked first.
 */
export function watchKeyboardBack(): () => void {
  if (Platform.OS !== 'android') return () => undefined;
  let stop: (() => void) | null = null;
  const end = () => {
    stop?.();
    stop = null;
  };
  const show = Keyboard.addListener('keyboardDidShow', () => {
    end();
    const sub = BackHandler.addEventListener('hardwareBackPress', closedKeyboard);
    stop = () => sub.remove();
  });
  const hide = Keyboard.addListener('keyboardDidHide', end);
  return () => {
    end();
    show.remove();
    hide.remove();
  };
}
