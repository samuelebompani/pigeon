import { useEffect, useRef } from 'react';
import { useIsFocused, usePreventRemove, useRouter } from 'expo-router';
import { useI18n } from './i18n';
import { goBack, setLeaveGuard } from './navigation';
import { useBackCloses, useDialog } from './ui';

/**
 * A form with changes asks before it is left, whichever way: arrow, Back, the list next to it, a notification.
 * Returns `allow`, to call after saving.
 */
export function useUnsavedChanges(changed: boolean, words: { title: string; body: string }, fallback?: string): () => void {
  const { t } = useI18n();
  const router = useRouter();
  const dialog = useDialog();
  const focused = useIsFocused();
  const ask = () => dialog.confirm({
    ...words, confirmLabel: t('settings.unsaved.leave'), cancelLabel: t('settings.unsaved.stay'), danger: true,
  });
  const letGo = usePreventRemove(changed, ({ repeat }) => void ask().then((leave) => leave && repeat()));
  const release = useRef<(() => void) | null>(null);
  const allow = () => {
    letGo();
    release.current?.(); // saved or given up: nobody asks again before the next page opens
  };
  // The browser's own Back button does not ask the navigator first.
  useBackCloses(changed && focused, () => void ask().then((leave) => {
    if (!leave) return;
    allow();
    goBack(router, fallback);
  }));
  const latest = useRef(ask);
  latest.current = ask;
  const allowed = useRef(allow);
  allowed.current = allow;
  useEffect(() => {
    if (!changed || !focused) return undefined;
    release.current = setLeaveGuard(async () => {
      const leave = await latest.current();
      if (leave) allowed.current();
      return leave;
    });
    return () => release.current?.();
  }, [changed, focused]);
  return allow;
}
