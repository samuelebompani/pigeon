import { getRandomValues } from 'expo-crypto';
import type { RandomBytes } from './protocol';

// Not getRandomBytes(): in development builds expo-crypto may answer that one with Math.random.
export const randomBytes: RandomBytes = (length) => getRandomValues(new Uint8Array(length));
