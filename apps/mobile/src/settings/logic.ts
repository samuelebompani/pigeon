// Pure helpers of the account screens.
import { isValidEmail, PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS, USERNAME_PATTERN } from '@pigeon/shared';

export type AuthField = 'username' | 'email' | 'password' | 'currentPassword' | 'code' | 'terms' | 'form';

const FIELD_OF: Record<string, AuthField> = {
  'auth.username_invalid': 'username', 'auth.username_taken': 'username', 'auth.user_not_found': 'username',
  'auth.email_invalid': 'email', 'auth.email_taken': 'email',
  'auth.password_invalid': 'password',
  'auth.current_password_wrong': 'currentPassword', 'auth.password_wrong': 'currentPassword',
  'auth.invalid_recovery_code': 'code', 'auth.invalid_email_code': 'code',
  'auth.terms_required': 'terms',
};

/** Which field an answer of the server is about, so the message appears under it. */
export function fieldOf(error: unknown): AuthField {
  return FIELD_OF[(error as { code?: string } | null)?.code ?? ''] ?? 'form';
}

export type FieldErrors = Partial<Record<AuthField, string>>;

const utf8Length = (text: string) => unescape(encodeURIComponent(text)).length;
export function isValidPassword(password: string): boolean {
  try {
    return [...password].length >= PASSWORD_MIN_CHARS && utf8Length(password) <= PASSWORD_MAX_BYTES;
  } catch {
    return false; // half of an emoji
  }
}
export const isValidUsername = (username: string): boolean => USERNAME_PATTERN.test(username.trim());

/** Codes of the wrong fields, checked before asking the server. */
export function checkRegistration(form: { username: string; email: string; password: string; terms: boolean }): Partial<Record<AuthField, string>> {
  return {
    ...(isValidUsername(form.username) ? {} : { username: 'auth.username_invalid' }),
    ...(form.email.trim() && !isValidEmail(form.email) ? { email: 'auth.email_invalid' } : {}),
    ...(isValidPassword(form.password) ? {} : { password: 'auth.password_invalid' }),
    ...(form.terms ? {} : { terms: 'auth.terms_required' }),
  };
}

/** "abcd1234efgh" typed from paper becomes "ABCD-1234-EFGH". */
export function formatRecoveryCode(text: string): string {
  const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return clean.match(/.{1,4}/g)?.join('-') ?? '';
}

/** Short name for a stored user agent ("Chrome · Linux"). */
export function deviceLabel(userAgent: string, appName = 'Pigeon'): string {
  const first = (pairs: Array<[RegExp, string]>) => pairs.find(([pattern]) => pattern.test(userAgent))?.[1] ?? '';
  const os = first([[/Android|okhttp/i, 'Android'], [/iPhone|iPad|iPod|CFNetwork/i, 'iOS'], [/Windows/i, 'Windows'], [/Macintosh|Mac OS X/i, 'macOS'], [/Linux/i, 'Linux']]);
  const client = first([[/okhttp|CFNetwork|Expo/i, appName], [/Edg\//i, 'Edge'], [/OPR\//i, 'Opera'], [/SamsungBrowser/i, 'Samsung Internet'],
    [/Firefox|FxiOS/i, 'Firefox'], [/Chrome|CriOS/i, 'Chrome'], [/Safari/i, 'Safari']]);
  return [client, os].filter(Boolean).join(' · ') || userAgent.slice(0, 40);
}

export const isPhoneAgent = (userAgent: string): boolean => /Android|iPhone|iPad|iPod|okhttp|CFNetwork/i.test(userAgent);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes) || 0)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** "3 d 4 h", "4 h 12 min", "12 min": the two biggest parts. International symbols, the same in every language. */
export function formatUptime(seconds: number): string {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}
