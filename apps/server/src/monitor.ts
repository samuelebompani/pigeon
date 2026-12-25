// The state of the machine for the admin page: memory, processor, disk, answers, sign-ins. Counts only, never who.
import os from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { MiddlewareHandler } from 'hono';
import type { AdminServer, ServerHistorySlot, ServerProblem } from '@pigeon/shared';
import type { AppEnv } from './auth';
import { config } from './config';
import { exec, one, query } from './db';
import { diskSpace } from './media';
import { notifyUsers } from './push';
import { onlineUserIds } from './realtime';

export const SAMPLE_MS = 5 * 60_000;
const SLOTS = 48;
const SLOT_MS = 30 * 60_000;
const DAY_MS = 24 * 3600_000;
/** Enough to know the slow ones, however busy it gets. */
const MAX_TIMES = 5000;

const fresh = () => ({ requests: 0, errors: 0, logins: 0, failedLogins: 0, signups: 0 });
let counted = fresh();
let times: number[] = [];
const delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();

/** Files take as long as the connection of whoever sends or loads them: they say nothing about the server. */
const isFile = (path: string) => path.startsWith('/api/media') || path === '/api/me/export';

/** Goes around everything else, so it also sees refused requests. */
export const countRequests: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { path, method } = c.req;
  if (method === 'OPTIONS' || path === '/api/health') return next();
  const started = performance.now();
  await next();
  const { status } = c.res;
  counted.requests += 1;
  if (status >= 500) counted.errors += 1;
  if (path === '/api/auth/login') {
    if (status === 200) counted.logins += 1;
    else if (status === 401 || status === 429) counted.failedLogins += 1;
  } else if (path === '/api/auth/register' && status === 201) counted.signups += 1;
  if (!isFile(path) && times.length < MAX_TIMES) times.push(performance.now() - started);
};

/** 95 of 100 answers were at least this fast. */
export function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]);
}

// --- Processor and memory of the whole machine: a container sees the host's numbers here ------------------------

function processorTimes(): { busy: number; total: number } {
  let [busy, total] = [0, 0];
  for (const { times: t } of os.cpus()) {
    const all = t.user + t.nice + t.sys + t.idle + t.irq;
    total += all;
    busy += all - t.idle;
  }
  return { busy, total };
}
function processorMeter(): () => number {
  let before = processorTimes();
  let last = 0;
  return () => {
    const now = processorTimes();
    // Too close together the difference is only noise.
    if (now.total - before.total > 500 * os.cpus().length) {
      last = Math.round(((now.busy - before.busy) / (now.total - before.total)) * 100);
      before = now;
    }
    return last;
  };
}
const processorSinceSample = processorMeter();
const processorNow = processorMeter();
/** Above this the container is stopped and started again (mem_limit). Without a limit Node answers with a huge number. */
function memoryLimit(): number | null {
  const limit = process.constrainedMemory();
  return limit > 0 && limit < os.totalmem() ? limit : null;
}
const memoryPercent = () => Math.round((1 - os.freemem() / os.totalmem()) * 100);

/** Every five minutes: one row for the charts, then the counters start again. */
export async function runServerSample(): Promise<void> {
  const [row, answers] = [counted, times];
  counted = fresh();
  times = [];
  delay.reset();
  await exec(
    `INSERT INTO server_samples (cpu, memory, online, requests, errors, response_ms, logins, failed_logins, signups)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
    [processorSinceSample(), memoryPercent(), onlineUserIds().size, row.requests, row.errors, p95(answers), row.logins, row.failedLogins, row.signups],
  );
  await exec("DELETE FROM server_samples WHERE at < NOW() - INTERVAL '7 days'");
  await tellAdmins((await buildServerStatus()).problems);
}

// --- Telling the administrators ------------------------------------------------------------------------------------

const QUIET_MS = 12 * 3600_000;
const ALERTS: Record<ServerProblem['code'], [it: string, en: string]> = {
  disk: ['Il disco si sta riempiendo.', 'The disk is filling up.'],
  memory: ['La memoria della macchina è quasi piena.', 'The machine’s memory is almost full.'],
  app: ['Pigeon usa quasi tutta la memoria che può avere.', 'Pigeon is using almost all the memory it may have.'],
  cpu: ['Il processore lavora al massimo da un quarto d’ora.', 'The processor has been at its limit for a quarter of an hour.'],
  database: ['Il database risponde lentamente.', 'The database is slow to answer.'],
  slow: ['Le risposte del server sono lente.', 'The server is slow to answer.'],
  errors: ['Ci sono stati errori nell’ultima ora.', 'There were errors in the last hour.'],
  logins: ['Molti accessi falliti nell’ultima ora.', 'Many failed logins in the last hour.'],
};
let previous = new Map<string, ServerProblem['level']>();
const told = new Map<string, { level: ServerProblem['level']; at: number }>();

/** What to say now: only problems seen twice in a row, each once in twelve hours, and again if it gets worse. */
export function newAlerts(problems: ServerProblem[], nowMs: number): ServerProblem[] {
  const fresh = problems.filter(({ code, level }) => {
    if (!previous.has(code)) return false;
    const last = told.get(code);
    return !last || nowMs - last.at > QUIET_MS || (level === 'bad' && last.level === 'warn');
  });
  previous = new Map(problems.map((p) => [p.code, p.level]));
  for (const { code, level } of fresh) told.set(code, { level, at: nowMs });
  return fresh;
}

async function tellAdmins(problems: ServerProblem[]): Promise<void> {
  const alerts = newAlerts(problems, Date.now());
  if (alerts.length === 0) return;
  const admins = await query<{ id: number; locale: string }>('SELECT id, locale FROM users WHERE is_admin');
  await notifyUsers(new Map(admins.map(({ id, locale }) => {
    const it = locale === 'it';
    return [id, {
      title: it ? 'Pigeon: controlla il server' : 'Pigeon: check the server',
      body: alerts.map((p) => ALERTS[p.code][it ? 0 : 1]).join(' '), data: { admin: true },
    }];
  })), null);
}

// --- The page --------------------------------------------------------------------------------------------------

type Sample = {
  at: Date; cpu: number; memory: number; online: number; requests: number; errors: number;
  response_ms: number; logins: number; failed_logins: number; signups: number;
};

/** Half hours of the last day, oldest first. Null where the server was off. */
export function historyOf(samples: Sample[], nowMs: number): Array<ServerHistorySlot | null> {
  const first = (Math.floor(nowMs / SLOT_MS) - SLOTS + 1) * SLOT_MS;
  return Array.from({ length: SLOTS }, (_, i) => {
    const from = first + i * SLOT_MS;
    const mine = samples.filter((s) => s.at.getTime() >= from && s.at.getTime() < from + SLOT_MS);
    if (mine.length === 0) return null;
    const sum = (pick: (s: Sample) => number) => mine.reduce((n, s) => n + pick(s), 0);
    const max = (pick: (s: Sample) => number) => Math.max(...mine.map(pick));
    return {
      at: new Date(from).toISOString(), cpu: Math.round(sum((s) => s.cpu) / mine.length), memory: max((s) => s.memory),
      online: max((s) => s.online), requests: sum((s) => s.requests), errors: sum((s) => s.errors), failedLogins: sum((s) => s.failed_logins),
    };
  });
}

type Reading = {
  memoryPercent: number; appPercent: number; cpuPercent: number; diskFree: number; diskTotal: number; databaseMs: number; responseMs: number;
  errorsLastHour: number; failedLoginsLastHour: number;
};
/** What deserves a look, the worst first. */
export function problemsOf(now: Reading): ServerProblem[] {
  const found: ServerProblem[] = [];
  const add = (code: ServerProblem['code'], value: number, warn: number, bad: number) => {
    if (value >= warn) found.push({ code, level: value >= bad ? 'bad' : 'warn' });
  };
  // Below the first uploads stop; the deploy script needs 3 GB.
  if (now.diskFree < config.mediaMinFreeBytes) found.push({ code: 'disk', level: 'bad' });
  else if (now.diskFree < Math.max(3 * 1024 ** 3, config.mediaMinFreeBytes * 1.5)) found.push({ code: 'disk', level: 'warn' });
  add('memory', now.memoryPercent, 85, 95);
  add('app', now.appPercent, 75, 90);
  add('cpu', now.cpuPercent, 85, 97);
  add('database', now.databaseMs, 250, 2000);
  add('slow', now.responseMs, 1000, 5000);
  add('errors', now.errorsLastHour, 5, 50);
  add('logins', now.failedLoginsLastHour, 50, 500);
  return found.sort((a, b) => Number(b.level === 'bad') - Number(a.level === 'bad'));
}

export async function buildServerStatus(nowMs = Date.now()): Promise<AdminServer> {
  const asked = performance.now();
  await one('SELECT 1 AS ok');
  const answerMs = Math.round(performance.now() - asked);
  const [samples, database, devices, disk] = await Promise.all([
    query<Sample>('SELECT * FROM server_samples WHERE at > $1 ORDER BY at', [new Date(nowMs - DAY_MS)]),
    one<{ bytes: number; connections: number }>(
      `SELECT pg_database_size(current_database())::bigint AS bytes,
              (SELECT COUNT(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections`,
    ),
    one<{ day: number; week: number }>(
      `SELECT COUNT(*) FILTER (WHERE last_used_at > NOW() - INTERVAL '24 hours')::int AS day,
              COUNT(*) FILTER (WHERE last_used_at > NOW() - INTERVAL '7 days')::int AS week
         FROM refresh_tokens WHERE expires_at > NOW()`,
    ),
    diskSpace(),
  ]);
  const online = onlineUserIds().size;
  const since = (ms: number) => samples.filter((s) => s.at.getTime() > nowMs - ms);
  const total = (rows: Sample[], pick: (s: Sample) => number, current: number) => rows.reduce((n, s) => n + pick(s), current);
  const recent = since(15 * 60_000);
  const lastHour = since(3600_000);
  const cpuPercent = processorNow();
  const { rss } = process.memoryUsage();
  const limit = memoryLimit();
  // A few slow answers right after a restart are not a problem yet.
  const responseMs = times.length >= 20 ? p95(times) : recent.at(-1)?.response_ms ?? p95(times);
  const problems = problemsOf({
    memoryPercent: memoryPercent(), appPercent: limit ? (rss / limit) * 100 : 0, diskFree: disk.free, diskTotal: disk.total, databaseMs: answerMs, responseMs,
    // One busy moment is normal: only a quarter of an hour of it counts.
    cpuPercent: recent.length >= 2 ? Math.min(...recent.map((s) => s.cpu)) : 0,
    errorsLastHour: total(lastHour, (s) => s.errors, counted.errors),
    failedLoginsLastHour: total(lastHour, (s) => s.failed_logins, counted.failedLogins),
  });
  return {
    generatedAt: new Date(nowMs).toISOString(),
    level: problems[0]?.level ?? 'ok',
    problems,
    machine: {
      cpuPercent, cores: os.cpus().length, memoryUsed: os.totalmem() - os.freemem(), memoryTotal: os.totalmem(),
      diskFree: disk.free, diskTotal: disk.total, uptimeS: Math.round(os.uptime()),
    },
    app: { memory: rss, memoryLimit: limit, uptimeS: Math.round(process.uptime()), responseMs, longestPauseMs: Math.round(delay.max / 1e6) },
    database: { bytes: database?.bytes ?? 0, connections: database?.connections ?? 0, answerMs },
    access: {
      online, devices24h: devices?.day ?? 0, devices7d: devices?.week ?? 0,
      logins24h: total(samples, (s) => s.logins, counted.logins),
      failedLogins24h: total(samples, (s) => s.failed_logins, counted.failedLogins),
      signups24h: total(samples, (s) => s.signups, counted.signups),
      requests24h: total(samples, (s) => s.requests, counted.requests),
      errors24h: total(samples, (s) => s.errors, counted.errors),
    },
    history: historyOf(samples, nowMs),
  };
}
