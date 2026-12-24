import { Platform } from 'react-native';
import { getHaptics } from './native-modules';

export type HapticKind = 'tap' | 'select' | 'success' | 'warning' | 'error';

/** Small vibration for a touch. Does nothing on the web or where it is not available; never throws. */
export function haptic(kind: HapticKind = 'tap'): void {
  if (Platform.OS === 'web') return;
  const Haptics = getHaptics();
  if (!Haptics) return;
  try {
    const run =
      kind === 'tap' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        : kind === 'select' ? Haptics.selectionAsync()
          : Haptics.notificationAsync(
            kind === 'success' ? Haptics.NotificationFeedbackType.Success
              : kind === 'warning' ? Haptics.NotificationFeedbackType.Warning
                : Haptics.NotificationFeedbackType.Error,
          );
    run.catch(() => undefined);
  } catch {
    // no vibration motor
  }
}
