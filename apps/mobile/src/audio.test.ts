import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

type Status = Record<string, unknown>;
const calls: string[] = [];
let emit: (status: Status) => void = () => undefined;
const player = {
  addListener: (_: string, listener: (status: Status) => void) => { emit = listener; return { remove() {} }; },
  play: () => calls.push('play'), pause: () => calls.push('pause'), replace: () => calls.push('replace'),
  seekTo: async (to: number) => { calls.push(`seek ${to}`); }, setPlaybackRate: () => undefined,
};
mock.module('./native-modules', { namedExports: { getAudio: () => ({ setAudioModeAsync: async () => undefined, createAudioPlayer: () => player }) } });
mock.module('./data/http', { namedExports: { ApiRequestError: Error } });

test('a finished voice note starts again from the beginning', async () => {
  const { togglePlayback } = await import('./audio');
  await togglePlayback('a', 'file:a', 3000);
  emit({ playing: true, isLoaded: true, currentTime: 2.9, duration: 3 });
  emit({ didJustFinish: true });
  calls.length = 0;
  await togglePlayback('a', 'file:a', 3000);
  assert.deepEqual(calls, ['seek 0', 'play']);
});

test('a voice note that failed is loaded again on the next tap', async () => {
  const { togglePlayback } = await import('./audio');
  let told = 0;
  await togglePlayback('b', 'file:b', 3000, () => { told += 1; });
  emit({ error: 'offline', isLoaded: false });
  assert.equal(told, 1);
  calls.length = 0;
  await togglePlayback('b', 'file:b', 3000);
  assert.ok(calls.includes('replace'));
});
