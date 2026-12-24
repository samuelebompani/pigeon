import type { RandomBytes } from './protocol';

// Throws where the browser has no secure source. There is no fallback on purpose.
export const randomBytes: RandomBytes = (length) => globalThis.crypto.getRandomValues(new Uint8Array(length));
