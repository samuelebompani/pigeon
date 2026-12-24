import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRegistration, deviceLabel, fieldOf, formatBytes, formatUptime, formatRecoveryCode, isPhoneAgent, isValidPassword } from './logic';

test('server answers land under the right field', () => {
  assert.equal(fieldOf({ code: 'auth.username_taken' }), 'username');
  assert.equal(fieldOf({ code: 'auth.invalid_email_code' }), 'code');
  assert.equal(fieldOf({ code: 'common.network' }), 'form');
  assert.equal(fieldOf(null), 'form');
});

test('registration is checked before asking the server', () => {
  assert.deepEqual(checkRegistration({ username: ' anna ', email: '', password: '12345678', terms: true }), {});
  assert.deepEqual(Object.keys(checkRegistration({ username: 'a b', email: 'x@', password: 'short', terms: false })).sort(), ['email', 'password', 'terms', 'username']);
});

test('passwords: 8 characters, 72 bytes', () => {
  assert.equal(isValidPassword('piccione'), true);
  assert.equal(isValidPassword('🕊️'.repeat(20)), false);
  assert.equal(isValidPassword('a'.repeat(73)), false);
});

test('recovery codes can be typed any way', () => {
  assert.equal(formatRecoveryCode('abcd1234efgh'), 'ABCD-1234-EFGH');
  assert.equal(formatRecoveryCode(' ab-cd 1'), 'ABCD-1');
  assert.equal(formatRecoveryCode(''), '');
});

test('devices have readable names', () => {
  const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  assert.equal(deviceLabel(chrome), 'Chrome · Linux');
  assert.equal(deviceLabel('okhttp/4.12.0'), 'Pigeon · Android');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605 Version/26.0 Mobile/15E148 Safari/604.1'), 'Safari · iOS');
  assert.equal(isPhoneAgent(chrome), false);
  assert.equal(isPhoneAgent('okhttp/4.12.0'), true);
});

test('sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(25 * 1024 * 1024), '25 MB');
});

test('how long the server has been on', () => {
  assert.deepEqual([0, 59 * 60, 3600, 3600 * 4 + 720, 86400 * 3, 86400 * 3 + 3600 * 4 + 60].map(formatUptime),
    ['0 min', '59 min', '1 h', '4 h 12 min', '3 d', '3 d 4 h']);
});
