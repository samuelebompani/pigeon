import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// As on Android: the listener added last is asked first, and the first one that answers true ends it.
const backs: Array<() => boolean | null | undefined> = [];
const listeners: Record<string, () => void> = {};
let open = false;
mock.module('react-native', { namedExports: {
  Platform: { OS: 'android' },
  BackHandler: { addEventListener: (_name: string, run: () => boolean) => {
    backs.push(run);
    return { remove: () => void backs.splice(backs.indexOf(run), 1) };
  } },
  Keyboard: {
    isVisible: () => open,
    dismiss: () => { open = false; listeners.keyboardDidHide?.(); },
    addListener: (name: string, run: () => void) => { listeners[name] = run; return { remove: () => delete listeners[name] }; },
  },
} });
const load = () => import('../src/ui/hardware-back');
const press = () => [...backs].reverse().some((run) => run());
const showKeyboard = () => { open = true; listeners.keyboardDidShow(); };

test('Back with the keyboard open only closes the keyboard', async () => {
  const { watchKeyboardBack } = await load();
  let left = 0;
  const router = () => { left += 1; return true; };
  backs.push(router);
  const stop = watchKeyboardBack();
  showKeyboard();
  assert.equal(press(), true);
  assert.deepEqual([open, left], [false, 0]);
  press();
  assert.equal(left, 1, 'the next one leaves the screen');

  // Closed by Android itself, or by sending: nothing is left behind to swallow a press.
  showKeyboard();
  open = false;
  listeners.keyboardDidHide();
  press();
  assert.equal(left, 2);
  stop();
  assert.deepEqual([backs.length, Object.keys(listeners).length], [1, 0]);
  backs.length = 0;
});

test('a screen with its own Back also closes the keyboard first', async () => {
  const { onHardwareBack, watchKeyboardBack } = await load();
  let ran = 0;
  const stopWatching = watchKeyboardBack();
  showKeyboard();
  const stop = onHardwareBack(() => { ran += 1; }); // registered later, so it is asked first
  press();
  assert.deepEqual([open, ran], [false, 0]);
  press();
  assert.equal(ran, 1);
  stop();
  stopWatching();
  assert.equal(backs.length, 0);
});
