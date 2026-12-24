import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const kept = new Map([['pigeon.pushToken', 'expo-1']]);
const calls: string[] = [];
let network = false;
mock.module('react-native', { namedExports: { Platform: { OS: 'android' } } });
mock.module('expo-constants', { defaultExport: {} });
mock.module('../src/storage', { namedExports: { storage: {
  get: async (k: string) => kept.get(k) ?? null, set: async (k: string, v: string) => void kept.set(k, v), remove: async (k: string) => void kept.delete(k),
} } });
mock.module('../src/api', { namedExports: { getApiSession: () => null, api: async () => { calls.push('server'); if (!network) throw new Error('offline'); } } });
mock.module('../src/native-modules', { namedExports: { getDevice: () => null, getNotifications: () => ({
  unregisterForNotificationsAsync: async () => { calls.push('phone'); if (!network) throw new Error('offline'); },
}) } });

test('a logout without a network destroys the phone\'s token as soon as it can', async () => {
  const { finishUnregisterPush, unregisterPush } = await import('../src/push');
  await unregisterPush();
  assert.deepEqual([...calls].sort(), ['phone', 'server']);
  assert.deepEqual([...kept.keys()], ['pigeon.pushRevoke']);
  network = true;
  await finishUnregisterPush();
  assert.equal(kept.size, 0);
  calls.length = 0;
  await finishUnregisterPush();
  assert.deepEqual(calls, []);
});
