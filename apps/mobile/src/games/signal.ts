import { useSyncExternalStore } from 'react';

/** One value outside React: the game writes it, and only the small views that read it render again. */
export type Signal<T> = { get: () => T; set: (next: T) => void; subscribe: (listener: () => void) => () => void };

export function signal<T>(initial: T): Signal<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const useSignal = <T,>(source: Signal<T>): T => useSyncExternalStore(source.subscribe, source.get, source.get);
