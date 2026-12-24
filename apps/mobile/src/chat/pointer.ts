import { Platform } from 'react-native';

/** Fingers rather than a mouse: long press and swipe instead of hover and right click. */
export const TOUCH = Platform.OS !== 'web'
  || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
