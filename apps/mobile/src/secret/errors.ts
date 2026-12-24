/** `code` is a translation key. Codes that come from the server are passed through unchanged. */
export class SecretError extends Error {
  constructor(public code: string, public retryable = false) {
    super(code); // never put a key or a text in here: errors get logged
    this.name = 'SecretError';
  }
}

/** Codes made on this device. The server adds its own (`secret.closed`, `secret.other_device`, ...). */
export const LOCAL_ERRORS = [
  'secret.key_invalid', // the other side's public key is malformed or dangerous
  'secret.malformed', 'secret.replayed', 'secret.too_far_ahead', 'secret.decrypt_failed', // one letter, counted as unreadable
  'secret.empty', 'secret.too_long', 'secret.exhausted',
  'secret.not_accepted', 'secret.closed', 'secret.keys_lost', 'secret.keys_changed',
  'secret.storage', // this device could not save, so nothing was sent
  'secret.busy', // another tab changed the chat at the same moment; try again
  'secret.signed_out',
] as const;

type HttpLike = { code?: unknown; status?: unknown };

/** Accepts the app's ApiRequestError without importing it. */
export function toSecretError(err: unknown): SecretError {
  if (err instanceof SecretError) return err;
  const { code, status } = (err ?? {}) as HttpLike;
  if (typeof code === 'string' && typeof status === 'number') {
    return new SecretError(code, status === 0 || status === 401 || status === 408 || status === 429 || status >= 500);
  }
  return new SecretError('common.network', true);
}
