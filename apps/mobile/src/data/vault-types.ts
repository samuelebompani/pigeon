/**
 * Small secrets: private keys and ratchet state. Unlike the cache, a failed write throws, because losing a key
 * without noticing would break a secret chat. Values are never logged and are not part of any export.
 * Names may use letters, digits, dots, dashes and underscores.
 */
export interface Vault {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Called on logout, on account change and when the server ends the session. */
  clear(): Promise<void>;
}

const NAME = /^[A-Za-z0-9._-]{1,120}$/;
export function assertName(name: string): string {
  if (!NAME.test(name)) throw new Error('Invalid vault name');
  return name;
}
