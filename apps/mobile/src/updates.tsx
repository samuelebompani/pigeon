import { useEffect } from 'react';
import { Platform } from 'react-native';
import { sync } from './data/client';
import { useI18n } from './i18n';
import { onAppVisible } from './lifecycle';
import { getUpdates } from './native-modules';
import { useToast } from './toast';
import { isTyping } from './typing-guard';

const CHECK_EVERY_MS = 30 * 60_000;

/**
 * Over-the-air updates. A new bundle is downloaded quietly and used from the next cold start. The app never
 * restarts by itself: it offers a restart, waits while somebody is typing, and saves drafts first.
 */
export function OtaUpdater() {
  const { showToast } = useToast();
  const { t } = useI18n();

  useEffect(() => {
    const Updates = Platform.OS === 'web' || __DEV__ ? null : getUpdates();
    if (!Updates?.isEnabled) return;
    let busy = false;
    let ready = false;
    let lastCheck = 0;
    let waiting: ReturnType<typeof setInterval> | null = null;

    const restart = async () => {
      if (isTyping()) return; // the offer comes back at the next opening
      try {
        await sync.flush();
        await Updates.reloadAsync();
      } catch {
        // it will be used at the next start anyway
      }
    };
    const offer = () => {
      if (isTyping()) return false;
      showToast(t('updates.ready'), { tone: 'success', duration: 8000, onPress: () => void restart() });
      return true;
    };
    const offerWhenQuiet = () => {
      if (waiting || offer()) return;
      waiting = setInterval(() => {
        if (!offer()) return;
        if (waiting) clearInterval(waiting);
        waiting = null;
      }, 15_000);
    };
    const check = async () => {
      if (busy || Date.now() - lastCheck < CHECK_EVERY_MS) return;
      busy = true;
      lastCheck = Date.now();
      try {
        if (!ready && (await Updates.checkForUpdateAsync()).isAvailable) ready = (await Updates.fetchUpdateAsync()).isNew;
        if (ready) offerWhenQuiet();
      } catch {
        // offline, or the update server is unreachable: tried again later
      } finally {
        busy = false;
      }
    };

    void check();
    const stop = onAppVisible((visible) => {
      if (visible) void check();
    });
    return () => {
      stop();
      if (waiting) clearInterval(waiting);
    };
  }, [showToast, t]);

  return null;
}
