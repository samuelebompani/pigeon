import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import type { PigeonLifeStage, PigeonStyle } from '@pigeon/shared';
import type { LeaderboardEntry } from '@pigeon/shared';

export type GameResult = { score: number; finished: boolean };
export type GameFieldProps = {
  seed: number; width: number; height: number; topInset: number;
  running: boolean;
  style: PigeonStyle; stage: PigeonLifeStage; scenery: string; night: boolean; label: string;
  /** Best scores of the others, to cheer when one is passed. */
  rivals: readonly LeaderboardEntry[];
  onOver: (result: GameResult) => void;
};

/** Keyboard of a computer. `press` gets the key and whether it is down; return true when it was used. */
export function useKeys(active: boolean, press: (key: string, down: boolean) => boolean): void {
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    if (!active || Platform.OS !== 'web') return undefined;
    const held = new Set<string>();
    const on = (event: KeyboardEvent) => {
      const down = event.type === 'keydown';
      if (down ? event.ctrlKey || event.metaKey || event.altKey : !held.delete(event.key)) return;
      if (down) held.add(event.key);
      if (latest.current(event.key, down) && event.cancelable) event.preventDefault();
    };
    // A pause or another window never tells that a key came up: without this the pigeon would run on by itself.
    const release = () => {
      const keys = [...held];
      held.clear();
      for (const key of keys) latest.current(key, false);
    };
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('blur', release);
      window.removeEventListener('keydown', on);
      window.removeEventListener('keyup', on);
    };
  }, [active]);
}
