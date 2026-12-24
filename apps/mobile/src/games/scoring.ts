import { GAME_MAX_SCORE, GAME_MIN_GAP_S, type GameId, type LeaderboardEntry } from '@pigeon/shared';

/** What the server accepts: a whole number inside the limits. */
export function validScore(game: GameId, score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(GAME_MAX_SCORE[game], Math.floor(score)));
}

/** Milliseconds to wait before sending, so an honest quick game is never refused as too fast. */
export function submitDelay(game: GameId, lastSentAt: number | null, now: number): number {
  if (lastSentAt === null) return 0;
  // A clock set back must not make anybody wait for ever.
  const gap = GAME_MIN_GAP_S[game] * 1000 + 400;
  return Math.max(0, Math.min(gap, lastSentAt + gap - now));
}

export type Ranked = LeaderboardEntry & { place: number; me: boolean };

/** Places for the weekly board. Equal scores share a place. */
export function rank(board: readonly LeaderboardEntry[], myId: number | null | undefined): Ranked[] {
  const sorted = [...board].sort((a, b) => b.score - a.score);
  return sorted.map((entry) => ({
    ...entry, me: entry.user.id === myId, place: sorted.findIndex((other) => other.score === entry.score) + 1,
  }));
}

/** The next person to overtake: the lowest best score above mine. */
export function nextRival(board: readonly LeaderboardEntry[], myId: number | null | undefined, score: number): LeaderboardEntry | null {
  return board.filter((e) => e.user.id !== myId && e.score > score).sort((a, b) => a.score - b.score)[0] ?? null;
}
