// Small in-memory sliding-window limiter. Good enough for a single-node server;
// swap for Redis if you ever run several instances.

type Bucket = number[];

const buckets = new Map<string, Bucket>();
const FAILURES = new Map<string, number[]>();

let lastSweep = Date.now();
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, list] of buckets) {
    const keep = list.filter((t) => now - t < 24 * 3600_000);
    if (keep.length === 0) buckets.delete(key);
    else buckets.set(key, keep);
  }
  for (const [key, list] of FAILURES) {
    const keep = list.filter((t) => now - t < 15 * 60_000);
    if (keep.length === 0) FAILURES.delete(key);
    else FAILURES.set(key, keep);
  }
}

/** Returns true when the action is still within `limit` hits per `windowMs`. */
export function withinLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  sweep(now);
  const list = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  buckets.set(key, list);
  return list.length < limit;
}

export function recordHit(key: string, now = Date.now()): void {
  const list = buckets.get(key) ?? [];
  list.push(now);
  buckets.set(key, list);
}

const LOGIN_MAX_FAILURES = 5; // per username
const LOGIN_MAX_FAILURES_PER_IP = 25; // shared NATs would otherwise lock everyone out
const LOGIN_WINDOW_MS = 15 * 60_000;
// Checking a password is expensive even when it is right. Generous for an address, which a whole school may share.
const LOGIN_MAX_PER_USER = 20;
const LOGIN_MAX_PER_IP = 100;

function failureCount(key: string, now: number): number {
  return (FAILURES.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS).length;
}

/**
 * What per-person limits count on: the account itself, or the name that was typed when there is none.
 * The database and JavaScript do not agree on every capital letter (İ), so a typed name alone could be varied.
 */
export function accountKey(user: { id: number } | null, typed: string): string {
  return user ? `id:${user.id}` : typedKey(typed);
}

/**
 * Cut, because limits stay in memory for a day and anybody can type a novel. No name or address is longer.
 * Copied through a buffer: a slice alone would keep the whole novel alive behind it.
 */
export const typedKey = (typed: string): string => `name:${Buffer.from(typed.slice(0, 254).toLowerCase()).toString()}`;

/** Counts a login that is about to check a password, good or bad. False when there were too many. */
export function takeLogin(ip: string, account: string, now = Date.now()): boolean {
  const [user, address] = [`login-user:${account}`, `login-ip:${ip}`];
  if (!withinLimit(user, LOGIN_MAX_PER_USER, LOGIN_WINDOW_MS, now) || !withinLimit(address, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MS, now)) return false;
  recordHit(user, now);
  recordHit(address, now);
  return true;
}

export function loginBlocked(ip: string, username: string, now = Date.now()): boolean {
  return failureCount(`user:${username.toLowerCase()}`, now) >= LOGIN_MAX_FAILURES
    || failureCount(`ip:${ip}`, now) >= LOGIN_MAX_FAILURES_PER_IP;
}

export function recordLoginFailure(ip: string, username: string, now = Date.now()): void {
  for (const key of [`ip:${ip}`, `user:${username.toLowerCase()}`]) {
    const list = (FAILURES.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
    list.push(now);
    FAILURES.set(key, list);
  }
}

/** After a good login. `ip` takes back the attempt that was counted in advance for that address. */
export function clearLoginFailures(username: string, ip?: string): void {
  FAILURES.delete(`user:${username.toLowerCase()}`);
  if (ip !== undefined) FAILURES.get(`ip:${ip}`)?.pop();
}
