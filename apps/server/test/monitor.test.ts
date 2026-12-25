import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { boot, fails } from './harness';

const app = await boot('monitor');
const { call, db, person } = app;
const { historyOf, newAlerts, p95, problemsOf, runServerSample } = await import('../src/monitor');
after(() => app.close());

test('admins see the state of the machine, nobody else does', async () => {
  const ada = await person('ada');
  fails(await call(ada, 'GET', '/admin/server'), 403, 'admin.required');
  await db.exec('UPDATE users SET is_admin = TRUE WHERE id = $1', [ada.id]);
  const before = (await call(ada, 'GET', '/admin/server')).body.access;
  await call(null, 'POST', '/auth/login', { username: ada.name, password: 'piccione-123' });
  await call(null, 'POST', '/auth/login', { username: ada.name, password: 'sbagliata-1' });
  const { status, body } = await call(ada, 'GET', '/admin/server');
  assert.equal(status, 200);
  assert.deepEqual([body.access.logins24h - before.logins24h, body.access.failedLogins24h - before.failedLogins24h], [1, 1]);
  assert.ok(body.access.signups24h >= 1 && body.access.devices24h >= 2);
  const { machine, database, app: own } = body;
  assert.ok(machine.memoryTotal > machine.memoryUsed && machine.memoryUsed > 0);
  assert.ok(machine.diskTotal > machine.diskFree && machine.cores > 0 && machine.cpuPercent >= 0 && machine.cpuPercent <= 100);
  assert.ok(database.bytes > 0 && database.connections > 0 && own.memory > 0);
  assert.equal(body.history.length, 48);
  assert.ok(!JSON.stringify(body).includes(ada.name), 'numbers only');
});

test('a sample keeps the counts, and only for a week', async () => {
  const [ada] = await db.query<{ id: number }>('SELECT id FROM users WHERE is_admin');
  assert.ok(ada);
  await db.exec("INSERT INTO server_samples (at, cpu, memory, online, requests, errors, response_ms, logins, failed_logins, signups) VALUES (NOW() - INTERVAL '8 days', 1, 1, 1, 1, 1, 1, 1, 1, 1)");
  await runServerSample();
  await runServerSample();
  const rows = await db.query<{ logins: number; signups: number }>('SELECT logins, signups FROM server_samples ORDER BY at');
  assert.deepEqual([rows.length, rows[0].logins, rows[1].logins, rows[1].signups], [2, 1, 0, 0], 'counted once, the old one gone');
});

test('half hours: averages, highest values, sums, and holes where the server was off', () => {
  const now = Date.parse('2026-12-24T12:10:00Z');
  const at = (minutes: number, cpu: number, memory: number, errors = 0) =>
    ({ at: new Date(now - minutes * 60_000), cpu, memory, online: cpu, requests: 10, errors, response_ms: 5, logins: 0, failed_logins: 1, signups: 0 });
  const slots = historyOf([at(5, 10, 40), at(8, 30, 50, 2), at(65, 90, 90)], now);
  assert.deepEqual(slots.at(-1), { at: '2026-12-24T12:00:00.000Z', cpu: 20, memory: 50, online: 30, requests: 20, errors: 2, failedLogins: 2 });
  assert.equal(slots.at(-2), null);
  assert.equal(slots.at(-3)?.cpu, 90);
});

test('problems: quiet when all is well, the worst first', () => {
  const fine = { memoryPercent: 60, appPercent: 10, cpuPercent: 20, diskFree: 50e9, diskTotal: 100e9, databaseMs: 2, responseMs: 40, errorsLastHour: 0, failedLoginsLastHour: 3 };
  assert.deepEqual(problemsOf(fine), []);
  assert.deepEqual(problemsOf({ ...fine, memoryPercent: 88, diskFree: 1000 }), [{ code: 'disk', level: 'bad' }, { code: 'memory', level: 'warn' }]);
  assert.deepEqual(problemsOf({ ...fine, failedLoginsLastHour: 60, errorsLastHour: 50 }).map((p) => p.code), ['errors', 'logins']);
  assert.deepEqual([p95([]), p95([5]), p95(Array.from({ length: 100 }, (_, i) => i + 1))], [0, 5, 96]);
});

test('admins are told once about a problem that lasts, and again when it gets worse', () => {
  const hour = 3600_000;
  const [warn, bad] = [[{ code: 'disk', level: 'warn' as const }], [{ code: 'disk', level: 'bad' as const }]] as Array<Parameters<typeof newAlerts>[0]>;
  const said = (problems: typeof warn, at: number) => newAlerts(problems, at).length;
  assert.deepEqual([said(warn, 0), said(warn, 1), said(warn, 2), said(bad, 3), said(bad, 4)], [0, 1, 0, 1, 0]);
  assert.deepEqual([said([], 5), said(bad, 6), said(bad, 7)], [0, 0, 0], 'comes and goes: still quiet');
  assert.deepEqual([said(bad, 13 * hour), said(bad, 14 * hour)], [1, 0], 'a reminder half a day later');
});
