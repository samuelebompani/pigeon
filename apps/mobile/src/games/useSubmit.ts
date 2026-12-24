import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameId } from '@pigeon/shared';
import { nest as nestActions } from '../data';
import { submitDelay, validScore } from './scoring';

export type SubmitState = 'none' | 'saving' | 'saved' | 'failed';

// The server wants a pause between two scores of the same game. It is kept across screens.
const lastSent = new Map<string, number>();

/** Sends a score, waiting when the last one is too recent. The wait goes on even if the player leaves. */
export function useSubmit(chatId: number) {
  const [state, setState] = useState<SubmitState>('none');
  const round = useRef(0);
  const alive = useRef(true);
  const waiting = useRef<{ game: GameId; score: number } | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const send = useCallback(async (game: GameId, score: number) => {
    round.current += 1;
    const mine = round.current;
    const show = (next: SubmitState) => { if (alive.current && mine === round.current) setState(next); };
    waiting.current = { game, score };
    const value = validScore(game, score);
    if (value === 0) {
      show('none');
      return;
    }
    show('saving');
    const key = `${chatId}:${game}`;
    // Twice: a game on another device may have used the turn.
    for (let tries = 0; tries < 2; tries += 1) {
      const wait = submitDelay(game, lastSent.get(key) ?? null, Date.now());
      if (wait > 0) await new Promise((resolve) => { setTimeout(resolve, wait); });
      lastSent.set(key, Date.now());
      try {
        await nestActions.submitScore(chatId, game, value);
        show('saved');
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== 'game.too_fast') break;
      }
    }
    show('failed');
  }, [chatId]);
  const retry = useCallback(() => {
    if (waiting.current) void send(waiting.current.game, waiting.current.score);
  }, [send]);
  return { state, send, retry };
}
