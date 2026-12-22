import test from 'node:test';
import assert from 'node:assert/strict';

// config.ts falls back to an ephemeral dev secret when JWT_SECRET is not set.
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-1234';

const { signAccessToken, verifyAccessToken, hashPassword, verifyPassword } = await import('./auth');
const { withinLimit, recordHit, loginBlocked, recordLoginFailure, clearLoginFailures } = await import('./ratelimit');

test('access tokens round-trip and reject tampering', () => {
  const token = signAccessToken(42, 3);
  const payload = verifyAccessToken(token);
  assert.ok(payload);
  assert.equal(payload?.sub, 42);
  assert.equal(payload?.epoch, 3);

  // Tampered payload keeps the old signature.
  const [header, , signature] = token.split('.');
  const forged = `${header}.${Buffer.from(JSON.stringify({ sub: 1, epoch: 0, iat: 0, exp: 9999999999 })).toString('base64url')}.${signature}`;
  assert.equal(verifyAccessToken(forged), null);

  // Expired token.
  const expired = signAccessToken(42, 3, Date.now() - 3600_000);
  assert.equal(verifyAccessToken(expired), null);
  assert.equal(verifyAccessToken('not-a-token'), null);
});

test('passwords are salted and verified with scrypt', async () => {
  const hash1 = await hashPassword('correct horse battery staple');
  const hash2 = await hashPassword('correct horse battery staple');
  assert.notEqual(hash1, hash2); // random salt
  assert.match(hash1, /^scrypt\$/);
  assert.equal(await verifyPassword('correct horse battery staple', hash1), true);
  assert.equal(await verifyPassword('wrong password', hash1), false);
  assert.equal(await verifyPassword('anything', 'garbage'), false);
});

test('sliding window limiter blocks after the limit', () => {
  const now = 1_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(withinLimit('k', 3, 10_000, now + i), true);
    recordHit('k', now + i);
  }
  assert.equal(withinLimit('k', 3, 10_000, now + 10), false);
  // Once the window passes, hits expire.
  assert.equal(withinLimit('k', 3, 10_000, now + 20_000), true);
});

test('login failures lock the username and clear on success', () => {
  const now = 5_000_000;
  assert.equal(loginBlocked('1.2.3.4', 'Alice', now), false);
  for (let i = 0; i < 5; i++) recordLoginFailure('1.2.3.4', 'Alice', now + i);
  assert.equal(loginBlocked('1.2.3.4', 'alice', now + 10), true);
  // Another user from the same IP is unaffected.
  assert.equal(loginBlocked('1.2.3.4', 'bob', now + 10), false);
  clearLoginFailures('alice');
  assert.equal(loginBlocked('1.2.3.4', 'alice', now + 10), false);
});
