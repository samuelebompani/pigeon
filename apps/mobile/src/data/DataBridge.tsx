import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import type { MeV2 } from '@pigeon/shared';
import { useAuth } from '../auth';
import { onAppVisible } from '../lifecycle';
import { useThemePreference } from '../theme-provider';
import { startSecretChats, stopSecretChats } from './secret-host';
import { http, realtime, sync } from './client';

/** Starts and stops the data layer with the session. Mounted once, in the root layout. */
export function DataBridge(): null {
  const { session } = useAuth();
  const { adoptPreference } = useThemePreference();
  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (userId === null) return;
    const user = http.getSession()?.user as MeV2 | undefined;
    if (!user) return;
    let active = true;
    // After the cache is ready: before that, data of a previous account may still be being wiped.
    void sync.start(user).then(() => {
      if (active) startSecretChats(userId);
    });
    adoptPreference(user.theme);
    realtime.start();
    return () => {
      active = false;
      realtime.stop();
      // Signed out, deleted or switched account: nothing readable stays behind. A plain unmount keeps the data.
      const wipe = http.getSession()?.user.id !== userId;
      if (!wipe) stopSecretChats();
      void sync.stop(wipe);
    };
  }, [userId, adoptPreference]);

  useEffect(() => {
    if (session) sync.setMe(session.user as MeV2);
  }, [session]);

  useEffect(() => {
    const stopWatching = onAppVisible((visible) => {
      realtime.setActive(visible, Platform.OS !== 'web');
      if (visible) sync.outbox?.kick();
      else void sync.flush();
    });
    // Android may stop timers in the background: make sure drafts are written on the way out.
    const sub = Platform.OS === 'web' ? null : AppState.addEventListener('memoryWarning', () => void sync.flush());
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return () => {
        stopWatching();
        sub?.remove();
      };
    }
    const back = () => {
      realtime.nudge();
      sync.outbox?.kick();
    };
    const leaving = () => void sync.flush();
    window.addEventListener('online', back);
    window.addEventListener('pagehide', leaving);
    return () => {
      stopWatching();
      window.removeEventListener('online', back);
      window.removeEventListener('pagehide', leaving);
    };
  }, []);

  return null;
}
