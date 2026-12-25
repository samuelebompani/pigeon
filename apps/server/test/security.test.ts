// Logins against password changes, recovery limits that give nothing away, blocks inside a group.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { argon2id } from 'hash-wasm';
import { boot, fails, settle } from './harness';

const t = await boot('security_test');
const { call, person, group, connect, say, db } = t;
const { hashPassword, issueRefreshToken } = await import('../src/auth');
const { accountKey, typedKey } = await import('../src/ratelimit');
after(t.close);
const from = (ip: string) => ({ 'x-forwarded-for': ip });

test('a login still on its way does not survive a new password', async () => {
  const who = await person('w');
  const [{ session_epoch: epoch }] = await db.query<{ session_epoch: number }>('SELECT session_epoch FROM users WHERE id = $1', [who.id]);
  await issueRefreshToken(who.id, '', epoch);
  assert.equal((await call(who, 'POST', '/me/password', { currentPassword: 'piccione-123', newPassword: 'nuova-password-77' })).status, 200);
  await assert.rejects(issueRefreshToken(who.id, '', epoch), { code: 'auth.invalid_credentials' });
  // Logins sent all along a change: whatever they answer, none may still work afterwards.
  const old = 'nuova-password-77';
  const token = (await call(null, 'POST', '/auth/login', { username: who.name, password: old })).body.accessToken;
  const change = call({ ...who, token }, 'POST', '/me/password', { currentPassword: old, newPassword: 'ancora-piu-nuova-1' });
  const logins = await Promise.all([0, 40, 90, 150, 220].map(async (ms, i) => {
    await settle(ms);
    return call(null, 'POST', '/auth/login', { username: who.name, password: old }, from(`10.7.0.${i}`));
  }));
  assert.equal((await change).status, 200);
  for (const { status, body } of logins) if (status === 200) assert.equal((await call(null, 'POST', '/auth/refresh', { refreshToken: body.refreshToken })).status, 401);
});

test('upgrading an old hash never brings the old password back', async () => {
  const who = await person('h');
  const weak = await argon2id({ password: 'piccione-123', salt: randomBytes(16), memorySize: 8192, iterations: 2, parallelism: 1, hashLength: 32, outputType: 'encoded' });
  await db.exec('UPDATE users SET password_hash = $1 WHERE id = $2', [weak, who.id]);
  const fresh = await hashPassword('nuova-password-77');
  const login = call(null, 'POST', '/auth/login', { username: who.name, password: 'piccione-123' }, from('10.7.1.1'));
  await settle(50); // the old hash is checked, the better one is being made
  await db.exec('UPDATE users SET password_hash = $1, session_epoch = session_epoch + 1 WHERE id = $2', [fresh, who.id]);
  await login;
  assert.equal((await call(null, 'POST', '/auth/login', { username: who.name, password: 'nuova-password-77' }, from('10.7.1.2'))).status, 200);
});

test('recovery limits do not say whose address it is, and remember little', async () => {
  const who = await person('m');
  await db.exec("UPDATE users SET email = 'm@example.org' WHERE id = $1", [who.id]);
  const ask = (identifier: string, i: number) => call(null, 'POST', '/auth/recover/request', { identifier }, from(`10.8.0.${i}`));
  for (let i = 0; i < 4; i += 1) assert.equal((await ask(who.name, i)).status, 200);
  fails(await ask(who.name, 9), 429, 'auth.too_many_attempts');
  for (const email of ['m@example.org', 'nessuno@example.org']) assert.equal((await ask(email, 10)).status, 200);

  const guess = (identifier: string, i: number) =>
    call(null, 'POST', '/auth/recover/email', { identifier, code: '000000', newPassword: 'nuova-password-77' }, from(`10.9.0.${i}`));
  for (let i = 0; i < 8; i += 1) fails(await guess(who.name, i), 401, 'auth.invalid_email_code');
  for (const email of ['m@example.org', 'nessuno@example.org']) fails(await guess(email, 20), 401, 'auth.invalid_email_code');
  assert.ok(typedKey('x'.repeat(200_000)).length < 300 && accountKey(null, 'x'.repeat(200_000)).length < 300);
});

test('in a group, somebody blocked does not see the other one read or type', async () => {
  const [anna, bruno, carla] = [await person('a'), await person('b'), await person('c')];
  const chatId = await group(carla, [anna, bruno]);
  await call(anna, 'PATCH', '/me', { readReceipts: true });
  const direct = await t.befriend(anna, bruno);
  await call(anna, 'POST', `/chats/${direct}/block`);
  const [sb, sc] = [await connect(bruno), await connect(carla)];
  const { id } = await say(carla, chatId, 'ciao');
  await call(anna, 'POST', `/chats/${chatId}/typing`, { typing: true });
  await call(anna, 'POST', `/chats/${chatId}/read`, { lastMessageId: id });
  for (const type of ['typing', 'chat:read', 'chat:delivered']) await sc.waitFor((e) => e.type === type && e.userId === anna.id);
  await settle();
  assert.deepEqual(sb.events.filter((e) => e.userId === anna.id).map((e) => e.type), []);
});
