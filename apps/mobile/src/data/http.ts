import { CLIENT_HEADER, CLIENT_VERSION, type Me } from '@pigeon/shared';

import { fromOldServer, fullAnswer, fullUser } from './compat';

export type Session = { user: Me; accessToken: string; refreshToken: string };

export class ApiRequestError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
    this.name = 'ApiRequestError';
  }
  /** True when trying again later can work: no network, timeout, busy or restarting server. */
  get retryable(): boolean {
    return this.status === 0 ? this.code !== 'common.cancelled' : this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown;
  /** False for auth endpoints that must not send or refresh a token. */
  auth?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type UploadOptions = {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Gives up when no byte moves for this long. */
  stallMs?: number;
};

/** What happened to the session: refreshed tokens, or the server said it is over. */
export type SessionChange = 'refreshed' | 'expired' | 'revoked' | 'adopted';
export type RefreshResult = 'ok' | 'offline' | 'expired';

type Raw = { status: number; data: unknown };

export type ApiDeps = {
  baseUrl: string;
  fetch?: typeof fetch;
  createXhr?: () => XMLHttpRequest;
  onSession: (next: Session | null, change: SessionChange) => void;
  /** Session on disk. On the web another tab may have rotated the token already. */
  readStored?: () => Promise<Session | null>;
  /** Runs a task while no other tab is refreshing. */
  exclusive?: <T>(task: () => Promise<T>) => Promise<T>;
};

const DEFAULT_TIMEOUT_MS = 20_000;
/** Codes that mean "this token is dead", as opposed to "wrong password". */
const TOKEN_CODES = new Set(['auth.required', 'auth.session_expired']);

const errorOf = (data: unknown) => (data as { error?: { code?: string; message?: string } } | null)?.error;

export function createApi(deps: ApiDeps) {
  const doFetch: typeof fetch = deps.fetch ?? ((...args) => fetch(...args));
  let session: Session | null = null;
  let refreshing: Promise<RefreshResult> | null = null;
  /** From the last answer that showed it: a rollback can bring version 1 back at any time. */
  let oldServer = false;

  async function raw(path: string, opts: RequestOptions, token: string | null): Promise<Raw> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const forward = () => controller.abort();
    if (opts.signal?.aborted) controller.abort();
    opts.signal?.addEventListener('abort', forward);
    try {
      const res = await doFetch(`${deps.baseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers: {
          [CLIENT_HEADER]: String(CLIENT_VERSION),
          ...(opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: controller.signal,
      });
      const text = await res.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        // A captive portal or proxy page: not our API, so treat it like a network problem.
        if (res.ok) throw new Error('not json');
      }
      return { status: res.status, data };
    } catch {
      if (opts.signal?.aborted) throw new ApiRequestError('common.cancelled', 'Cancelled', 0);
      if (timedOut) throw new ApiRequestError('common.timeout', 'Timeout', 0);
      throw new ApiRequestError('common.network', 'Network error', 0);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', forward);
    }
  }

  function commit(next: Session | null, change: SessionChange) {
    session = next;
    deps.onSession(next, change);
  }

  /** Takes the token another tab stored, if it is newer than ours. */
  async function adoptStored(used: string): Promise<boolean> {
    const stored = await deps.readStored?.().catch(() => null);
    if (!stored?.refreshToken || stored.refreshToken === used || stored.user.id !== session?.user.id) return false;
    commit(stored, 'adopted');
    return true;
  }

  async function runRefresh(): Promise<RefreshResult> {
    const used = session?.refreshToken;
    if (!used) return 'expired';
    if (await adoptStored(used)) return 'ok';
    let result: Raw;
    try {
      result = await raw('/api/auth/refresh', { method: 'POST', body: { refreshToken: used } }, null);
    } catch {
      return 'offline';
    }
    // Logged out or switched account while the request was in flight: the answer is no longer ours.
    if (session?.refreshToken !== used) return session ? 'ok' : 'expired';
    const next = result.data as Session | null;
    if (result.status === 200 && next?.accessToken && next.refreshToken) {
      commit({ ...session, ...next, user: fullUser(next.user ?? session.user) }, 'refreshed');
      return 'ok';
    }
    if (result.status !== 401) return 'offline'; // a 5xx or 429 says nothing about the session
    if (await adoptStored(used)) return 'ok';
    // Revoked: signed out from another device, new password or account deleted.
    commit(null, errorOf(result.data)?.code === 'auth.session_revoked' ? 'revoked' : 'expired');
    return 'expired';
  }

  /** Single flight: however many requests fail at once, the rotating refresh token is spent once. */
  function refresh(): Promise<RefreshResult> {
    refreshing ??= (deps.exclusive ? deps.exclusive(runRefresh) : runRefresh()).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  /** Runs a call with the current token, refreshing once if the server says it is dead. */
  async function withToken(call: (token: string | null) => Promise<Raw>): Promise<Raw> {
    // Whoever signs in meanwhile must not send this request again in their own name.
    const owner = session?.user.id;
    const sameOwner = () => {
      if (session && session.user.id !== owner) throw new ApiRequestError('common.cancelled', 'Another account signed in', 0);
    };
    if (refreshing) await refreshing;
    sameOwner();
    const token = session?.accessToken ?? null;
    const first = await call(token);
    if (first.status !== 401 || !TOKEN_CODES.has(errorOf(first.data)?.code ?? '') || !session) return first;
    sameOwner();
    // Someone else may have refreshed while this request was in flight.
    if (session.accessToken === token) {
      const outcome = await refresh();
      if (outcome === 'offline') throw new ApiRequestError('common.network', 'Network error', 0);
      if (outcome === 'expired') return first;
      sameOwner();
    }
    const second = await call(session?.accessToken ?? null);
    // The token another tab had stored may be old too: then this refresh is a real one.
    if (second.status !== 401 || !TOKEN_CODES.has(errorOf(second.data)?.code ?? '') || !session || (await refresh()) !== 'ok') return second;
    sameOwner();
    return call(session?.accessToken ?? null);
  }

  function unwrap<T>(result: Raw): T {
    if (result.status >= 200 && result.status < 300) {
      oldServer = fromOldServer(result.data) ?? oldServer;
      return fullAnswer(result.data) as T;
    }
    const err = errorOf(result.data);
    // Only an address the server does not have answers like this: a feature newer than the server.
    if (result.status === 404 && err?.code === 'common.not_found') throw new ApiRequestError('common.unsupported', err.message ?? '', 404);
    throw new ApiRequestError(err?.code ?? 'common.server', err?.message ?? 'Request failed', result.status);
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    if (opts.auth === false) return unwrap<T>(await raw(path, opts, null));
    return unwrap<T>(await withToken((token) => raw(path, opts, token)));
  }

  function rawUpload(path: string, form: FormData, opts: UploadOptions, token: string | null): Promise<Raw> {
    return new Promise((resolve, reject) => {
      if (opts.signal?.aborted) {
        reject(new ApiRequestError('common.cancelled', 'Cancelled', 0));
        return;
      }
      const xhr = deps.createXhr ? deps.createXhr() : new XMLHttpRequest();
      const stallMs = opts.stallMs ?? 45_000;
      let stall: ReturnType<typeof setTimeout>;
      const settle = (run: () => void) => {
        clearTimeout(stall);
        opts.signal?.removeEventListener('abort', cancel);
        run();
      };
      const fail = (code: string) => settle(() => reject(new ApiRequestError(code, code, 0)));
      const arm = () => {
        clearTimeout(stall);
        stall = setTimeout(() => {
          fail('common.timeout');
          xhr.abort();
        }, stallMs);
      };
      const cancel = () => {
        fail('common.cancelled');
        xhr.abort();
      };
      opts.signal?.addEventListener('abort', cancel);
      xhr.open('POST', `${deps.baseUrl}${path}`);
      xhr.setRequestHeader(CLIENT_HEADER, String(CLIENT_VERSION));
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      if (xhr.upload) {
        xhr.upload.onprogress = (event) => {
          arm();
          if (event.lengthComputable && event.total > 0) opts.onProgress?.(Math.min(1, event.loaded / event.total));
        };
      }
      xhr.onerror = () => fail('common.network');
      xhr.onload = () => settle(() => {
        let data: unknown = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
        resolve({ status: xhr.status, data });
      });
      arm();
      xhr.send(form);
    });
  }

  /** The form is built by a function because a FormData cannot always be sent twice. */
  async function upload<T>(path: string, form: () => Promise<FormData> | FormData, opts: UploadOptions = {}): Promise<T> {
    return unwrap<T>(await withToken(async (token) => rawUpload(path, await form(), opts, token)));
  }

  return {
    request,
    upload,
    refresh,
    getSession: () => session,
    /** True for a version 1 server, which silently ignores fields it does not know. */
    isOldServer: () => oldServer,
    setSession: (next: Session | null) => {
      session = next;
    },
  };
}

export type Api = ReturnType<typeof createApi>;
