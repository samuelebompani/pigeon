import { useCallback, useState } from 'react';
import { useErrorText } from '../i18n';
import { useToast } from '../toast';

/** Runs a server call, shows what went wrong, and says which button is busy. Resolves true when it worked. */
export function useAction() {
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (key: string, call: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(key);
    try {
      await call();
      if (done) showToast(done, { tone: 'success' });
      return true;
    } catch (error) {
      showToast(errorText(error), { tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  }, [errorText, showToast]);
  return { busy, run };
}
