import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let failures = 0;
mock.module('react-native', { namedExports: { Platform: { OS: 'android' } } });
mock.module('expo-secure-store', { namedExports: {
  getItemAsync: async () => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('Keystore busy');
    }
    return 'session';
  },
} });

test('a Keystore that fails for a moment does not sign anybody out, one that is broken does not hang', async () => {
  const { storage } = await import('../src/storage');
  failures = 3;
  assert.equal(await storage.get('pigeon.session'), 'session');
  failures = 100;
  assert.equal(await storage.get('pigeon.session'), null);
});
