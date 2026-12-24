import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

/** Whether the person can see the app: foreground on phones, visible tab on the web. */
export function isAppVisible(): boolean {
  if (Platform.OS === 'web') return typeof document === 'undefined' || document.visibilityState === 'visible';
  return AppState.currentState === 'active';
}

export function onAppVisible(listener: (visible: boolean) => void): () => void {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return () => undefined;
    const onChange = () => listener(isAppVisible());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }
  // iOS reports "inactive" for a glance at the notification shade; only "background" counts as leaving.
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') listener(true);
    else if (state === 'background') listener(false);
  });
  return () => sub.remove();
}

export function useAppVisible(): boolean {
  const [visible, setVisible] = useState(isAppVisible);
  useEffect(() => onAppVisible(setVisible), []);
  return visible;
}
