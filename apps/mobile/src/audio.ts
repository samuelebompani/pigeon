// One audio player for the whole app. A player per voice bubble keeps a native decoder alive for each of them
// and leaves dangling references to released players, which throws on the next tap.
import { useSyncExternalStore } from 'react';
import type { AudioPlayer } from 'expo-audio';
import { ApiRequestError } from './data/http';
import { getAudio } from './native-modules';

export type Playback = { id: string | null; playing: boolean; loading: boolean; position: number; duration: number; rate: number };

const IDLE: Playback = { id: null, playing: false, loading: false, position: 0, duration: 0, rate: 1 };
const STOPPED = { ...IDLE };
let state: Playback = IDLE;
let player: AudioPlayer | null = null;
/** The native player stands at the end: it plays again only after a seek. */
let ended = false;
let subscription: { remove(): void } | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<Playback>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

function ensurePlayer(): AudioPlayer {
  if (player) return player;
  const Audio = getAudio();
  if (!Audio) throw new ApiRequestError('audio.unavailable', 'Audio is not available', 0);
  // Voice notes are meant to be heard even with the iPhone switch on silent.
  Audio.setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
  player = Audio.createAudioPlayer(null, { updateInterval: 200 });
  subscription = player.addListener('playbackStatusUpdate', (status) => {
    if (state.id === null) return;
    if (status.error) {
      // play() cannot revive a failed source: forget it, so the next tap loads it again.
      failed();
      return;
    }
    if (status.didJustFinish) {
      ended = true;
      set({ playing: false, loading: false, position: 0 });
      return;
    }
    set({
      playing: status.playing, loading: !status.isLoaded || status.isBuffering,
      position: status.currentTime ?? 0, duration: status.duration || state.duration,
    });
  });
  return player;
}

let onFailure: (() => void) | null = null;
function failed(): void {
  set({ ...STOPPED, rate: state.rate });
  onFailure?.();
}

/** Plays `uri`, or pauses and resumes when it is already the current one. */
export async function togglePlayback(id: string, uri: string, durationMs = 0, onError?: () => void): Promise<void> {
  onFailure = onError ?? null;
  const target = ensurePlayer();
  if (state.id === id) {
    if (state.playing) {
      target.pause();
      set({ playing: false });
    } else {
      if (ended || (state.duration > 0 && state.position >= state.duration - 0.15)) await target.seekTo(0);
      ended = false;
      target.play();
      set({ playing: true });
    }
    return;
  }
  target.pause();
  ended = false;
  set({ id, playing: true, loading: true, position: 0, duration: durationMs / 1000 });
  target.replace({ uri });
  target.play();
  if (state.rate !== 1) target.setPlaybackRate(state.rate);
}

export async function seekPlayback(id: string, seconds: number): Promise<void> {
  if (state.id !== id || !player) return;
  await player.seekTo(seconds);
  ended = false;
  set({ position: seconds });
}

export function setPlaybackRate(rate: number): void {
  set({ rate });
  if (state.id && player) player.setPlaybackRate(rate);
}

/** Call when recording starts, or when the chat closes. */
export function stopPlayback(): void {
  try {
    player?.pause();
  } catch {
    // the native side is already gone
    subscription?.remove();
    player = null;
  }
  if (state.id !== null) set({ ...STOPPED, rate: state.rate });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Playback of one voice note. Bubbles that are not playing do not re-render. */
export function usePlayback(id: string): Playback {
  const read = () => (state.id === id ? state : IDLE);
  return useSyncExternalStore(subscribe, read, read);
}
