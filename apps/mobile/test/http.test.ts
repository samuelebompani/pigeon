import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiRequestError, createApi, type Session, type SessionChange } from '../src/data/http';
import { json, ME, tick } from './helpers';

const session = (n: number): Session => ({ user: ME as never, accessToken: `a${n}`, refreshToken: `r${n}` });
const dead = () => json({ error: { code: 'auth.session_expired', message: '' } }, 401);
const tokenOf = (init?: RequestInit) => (init?.headers as Record<string, string>).Authorization?.slice(7);

/** A server with one valid token pair, which every refresh rotates. */
function server(start = 1) {
  let current = start;
  const seen = { refreshes: 0, calls: 0, headers: [] as Array<Record<string, string>> };
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    seen.headers.push(init?.headers as Record<string, string>);
    await tick(3);
    if (String(url).endsWith('/refresh')) {
      seen.refreshes += 1;
      if (JSON.parse(String(init?.body)).refreshToken !== `r${current}`) return dead();
      current += 1;
      return json(session(current));
    }
    seen.calls += 1;
    return tokenOf(init) === `a${current}` ? json({ ok: true }) : dead();
  }) as typeof fetch;
  return { seen, fetch: fetchImpl, expire: () => { current = current * 100 + 1; } };
}

test('ten requests failing together spend the refresh token once', async () => {
  const srv = server(2);
  const changes: SessionChange[] = [];
  // a1 is stale, r2 is what the server accepts.
  const api = createApi({ baseUrl: '', fetch: srv.fetch, onSession: (_s, change) => changes.push(change) });
  api.setSession({ ...session(1), refreshToken: 'r2' });
  const results = await Promise.all(Array.from({ length: 10 }, () => api.request<{ ok: boolean }>('/x')));
  assert.ok(results.every((r) => r.ok));
  assert.equal(srv.seen.refreshes, 1);
  assert.deepEqual(changes, ['refreshed']);
  assert.equal(srv.seen.headers[0]['X-Pigeon-Client'], '2');
});

test('a failed refresh signs out only when the server says so', async () => {
  const changes: Array<[Session | null, SessionChange]> = [];
  let mode: 'offline' | 'busy' | 'dead' = 'offline';
  const api = createApi({
    baseUrl: '', onSession: (s, change) => changes.push([s, change]),
    fetch: (async (url: string) => {
      if (!String(url).endsWith('/refresh')) return dead();
      if (mode === 'offline') throw new TypeError('no network');
      return mode === 'busy' ? json({}, 503) : dead();
    }) as typeof fetch,
  });
  api.setSession(session(1));
  for (const m of ['offline', 'busy'] as const) {
    mode = m;
    await assert.rejects(api.request('/x'), (e: ApiRequestError) => e.code === 'common.network' && e.retryable);
    assert.ok(api.getSession(), `still signed in when ${m}`);
  }
  mode = 'dead';
  await assert.rejects(api.request('/x'), (e: ApiRequestError) => e.status === 401 && !e.retryable);
  assert.equal(api.getSession(), null);
  assert.deepEqual(changes, [[null, 'expired']]);
});

test('a session ended from afar is told apart from one that ran out', async () => {
  const changes: SessionChange[] = [];
  const api = createApi({
    baseUrl: '', onSession: (_s, change) => changes.push(change),
    fetch: (async (url: string) => (String(url).endsWith('/refresh') ? json({ error: { code: 'auth.session_revoked', message: '' } }, 401) : dead())) as typeof fetch,
  });
  api.setSession(session(1));
  await assert.rejects(api.request('/x'), (e: ApiRequestError) => e.status === 401 && !e.retryable);
  assert.equal(api.getSession(), null);
  assert.deepEqual(changes, ['revoked']);
});

test('a wrong password is not mistaken for a dead session', async () => {
  let refreshes = 0;
  const api = createApi({
    baseUrl: '', onSession: () => assert.fail('session must not change'),
    fetch: (async (url: string) => {
      if (String(url).endsWith('/refresh')) refreshes += 1;
      return json({ error: { code: 'auth.invalid_credentials' } }, 401);
    }) as typeof fetch,
  });
  api.setSession(session(1));
  await assert.rejects(api.request('/x'), (e: ApiRequestError) => e.code === 'auth.invalid_credentials');
  assert.equal(refreshes, 0);
});

test('takes the token another tab has already rotated', async () => {
  const srv = server(2);
  const api = createApi({ baseUrl: '', fetch: srv.fetch, onSession: () => undefined, readStored: async () => session(2) });
  api.setSession(session(1));
  assert.deepEqual(await api.request('/x'), { ok: true });
  assert.equal(srv.seen.refreshes, 0);
});

test('logging out while a refresh is in flight stays logged out', async () => {
  const srv = server(1);
  const api = createApi({ baseUrl: '', fetch: srv.fetch, onSession: () => assert.fail('must not come back') });
  api.setSession(session(1));
  const running = api.refresh();
  api.setSession(null);
  assert.equal(await running, 'expired');
  assert.equal(api.getSession(), null);
});

test('timeouts, cancellation and pages that are not JSON', async () => {
  const hang = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  })) as typeof fetch;
  const api = createApi({ baseUrl: '', fetch: hang, onSession: () => undefined });
  await assert.rejects(api.request('/x', { timeoutMs: 10 }), (e: ApiRequestError) => e.code === 'common.timeout' && e.retryable);
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 5);
  await assert.rejects(api.request('/x', { signal: abort.signal }), (e: ApiRequestError) => e.code === 'common.cancelled' && !e.retryable);
  const portal = createApi({ baseUrl: '', onSession: () => undefined, fetch: (async () => new Response('<html>')) as typeof fetch });
  await assert.rejects(portal.request('/x'), (e: ApiRequestError) => e.code === 'common.network');
});

test('uploads report progress, refresh once and rebuild the form', async () => {
  const srv = server(2);
  let forms = 0;
  class FakeXhr {
    upload: { onprogress?: (e: object) => void } = {};
    headers: Record<string, string> = {};
    status = 0;
    responseText = '';
    onload?: () => void;
    open() {}
    abort() {}
    setRequestHeader(k: string, v: string) { this.headers[k] = v; }
    send() {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
      const ok = this.headers.Authorization === 'Bearer a3';
      this.status = ok ? 201 : 401;
      this.responseText = JSON.stringify(ok ? { media: { id: 9 } } : { error: { code: 'auth.session_expired' } });
      setTimeout(() => this.onload?.(), 1);
    }
  }
  const api = createApi({ baseUrl: '', fetch: srv.fetch, onSession: () => undefined, createXhr: () => new FakeXhr() as never });
  api.setSession({ ...session(1), refreshToken: 'r2' });
  const progress: number[] = [];
  const result = await api.upload<{ media: { id: number } }>('/m', () => {
    forms += 1;
    return new FormData();
  }, { onProgress: (v) => progress.push(v) });
  assert.equal(result.media.id, 9);
  assert.equal(forms, 2);
  assert.equal(srv.seen.refreshes, 1);
  assert.deepEqual(progress, [0.5, 0.5]);
});

test('a request of one account is never sent again as another', async () => {
  const sent: Array<string | undefined> = [];
  const other = { ...session(9), user: { ...ME, id: 2 } as never };
  const api = createApi({
    baseUrl: '', onSession: () => undefined,
    fetch: (async (_url: string, init?: RequestInit) => { sent.push(tokenOf(init)); api.setSession(other); return dead(); }) as typeof fetch,
  });
  api.setSession(session(1));
  await assert.rejects(api.request('/api/chats/1/messages', { method: 'POST', body: {} }), { code: 'common.cancelled' });
  assert.deepEqual(sent, ['a1']);
});
