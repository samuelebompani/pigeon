import { useCallback, useEffect, useRef, useState } from 'react';
import { normalisePigeonStyle, type PigeonStyle } from '@pigeon/shared';
import { nest as nestActions } from '../data';
import { useShowError } from './Panels';

/** Look changes show at once and are sent one at a time; quick taps are merged into the last one. */
export function useStyleEditor(chatId: number, saved: PigeonStyle | null) {
  const showError = useShowError();
  const [local, setLocal] = useState<PigeonStyle | null>(null);
  const queue = useRef<{ running: boolean; next: PigeonStyle | null }>({ running: false, next: null });
  const current = useRef(saved);
  current.current = local ?? saved;

  const send = useCallback(async () => {
    const q = queue.current;
    if (q.running) return;
    q.running = true;
    try {
      while (q.next) {
        const style = q.next;
        q.next = null;
        await nestActions.style(chatId, style);
      }
    } catch (error) {
      q.next = null;
      showError(error);
    } finally {
      q.running = false;
      // From here the server's copy is the truth again, with the other person's changes too.
      setLocal(null);
    }
  }, [chatId, showError]);

  const change = useCallback((patch: Partial<PigeonStyle>) => {
    if (!current.current) return;
    const next = normalisePigeonStyle({ ...current.current, ...patch });
    current.current = next;
    setLocal(next);
    queue.current.next = next;
    void send();
  }, [send]);
  return { style: local ?? saved, change };
}

/** Runs one named action at a time and shows its error. Returns whether it worked. */
export function useBusy() {
  const showError = useShowError();
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const run = useCallback(async (name: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(name);
    try {
      await work();
      return true;
    } catch (error) {
      if (alive.current) showError(error);
      return false;
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }, [showError]);
  return { busy, run };
}
