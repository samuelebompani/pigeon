import { useCallback, useState } from 'react';
import { useErrorText, useI18n } from '../i18n';
import { haptic } from '../ui';
import { fieldOf, type AuthField, type FieldErrors } from './logic';

/** Errors under the right field, and a busy flag. `submit` takes the wrong fields first, then the call. */
export function useAuthForm() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const clear = useCallback((field: AuthField) => setErrors((now) => (now[field] || now.form ? { ...now, [field]: undefined, form: undefined } : now)), []);
  const submit = async (wrong: Partial<Record<AuthField, string>>, call: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    const found = Object.fromEntries(Object.entries(wrong).map(([field, code]) => [field, t(`error.${code}`)])) as FieldErrors;
    setErrors(found);
    if (Object.keys(found).length > 0) {
      haptic('error');
      return false;
    }
    setBusy(true);
    try {
      await call();
      return true;
    } catch (error) {
      haptic('error');
      setErrors({ [fieldOf(error)]: errorText(error) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { errors, busy, submit, clear, reset: () => setErrors({}) };
}
