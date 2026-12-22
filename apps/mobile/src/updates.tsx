import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { useToast } from './toast';
import { useI18n } from './i18n';

/**
 * EAS Update (OTA): when the app starts or returns to the foreground, check for a
 * newer JS bundle for this native build's runtime version, download it and offer
 * a one-tap restart. Native-module changes still require a new build.
 * Runs on cold start and whenever the app returns to the foreground (native only).
 */
export function OtaUpdater() {
  const { showToast } = useToast();
  const { t } = useI18n();
  const busyRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;

    const check = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!result.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if (fetched.isNew) {
          showToast(t('updates.ready'), {
            tone: 'success',
            duration: 8000,
            onPress: () => {
              void Updates.reloadAsync();
            },
          });
        }
      } catch {
        // offline or update server unreachable: retried on next foreground
      } finally {
        busyRef.current = false;
      }
    };

    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [showToast, t]);

  return null;
}
