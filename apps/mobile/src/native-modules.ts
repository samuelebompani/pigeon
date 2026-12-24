// Optional native modules. An over-the-air update, or Expo Go, can run this JavaScript in a binary that lacks
// one of them; importing it at the top of a file would then crash the app at start. These loaders return null.
type Loader<T> = () => T | null;

function lazy<T>(name: string, load: () => T): Loader<T> {
  let value: T | null | undefined;
  return () => {
    if (value === undefined) {
      try {
        value = load();
      } catch (err) {
        value = null;
        console.warn(`[native] ${name} is not available:`, (err as Error)?.message);
      }
    }
    return value;
  };
}

export const getAudio = lazy('expo-audio', () => require('expo-audio') as typeof import('expo-audio'));
export const getVideo = lazy('expo-video', () => require('expo-video') as typeof import('expo-video'));
export const getHaptics = lazy('expo-haptics', () => require('expo-haptics') as typeof import('expo-haptics'));
export const getNotifications = lazy('expo-notifications', () => require('expo-notifications') as typeof import('expo-notifications'));
export const getDevice = lazy('expo-device', () => require('expo-device') as typeof import('expo-device'));
export const getUpdates = lazy('expo-updates', () => require('expo-updates') as typeof import('expo-updates'));
export const getImagePicker = lazy('expo-image-picker', () => require('expo-image-picker') as typeof import('expo-image-picker'));
export const getImageManipulator = lazy('expo-image-manipulator', () => require('expo-image-manipulator') as typeof import('expo-image-manipulator'));
export const getDocumentPicker = lazy('expo-document-picker', () => require('expo-document-picker') as typeof import('expo-document-picker'));
export const getSharing = lazy('expo-sharing', () => require('expo-sharing') as typeof import('expo-sharing'));
export const getClipboard = lazy('expo-clipboard', () => require('expo-clipboard') as typeof import('expo-clipboard'));
