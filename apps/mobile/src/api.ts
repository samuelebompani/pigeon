import type { Me } from '@pigeon/shared';
import { API_URL } from './config';

export type Session = {
  user: Me;
  accessToken: string;
  refreshToken: string;
};

export class ApiRequestError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

let session: Session | null = null;
let onSessionChange: ((next: Session | null) => void) | null = null;
let refreshInFlight: Promise<boolean> | null = null;

export function setApiSession(next: Session | null): void {
  session = next;
}

export function getApiSession(): Session | null {
  return session;
}

/** AuthProvider registers itself here so refreshed tokens propagate to React state + storage. */
export function setSessionChangeHandler(handler: (next: Session | null) => void): void {
  onSessionChange = handler;
}

async function rawRequest<T>(
  path: string,
  opts: { method?: string; body?: unknown; token?: string | null },
): Promise<{ status: number; data: T | null }> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiRequestError('common.network', 'Network error', 0);
  }
  let data: T | null = null;
  try {
    data = (await res.json()) as T;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

export async function refreshSession(): Promise<boolean> {
  if (!session?.refreshToken) return false;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const { status, data } = await rawRequest<Session>('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken: session?.refreshToken },
      });
      if (status !== 200 || !data) return false;
      session = data;
      setApiSession(data);
      onSessionChange?.(data);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Set to false for auth endpoints that must not trigger a token refresh. */
  auth?: boolean;
};

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const withAuth = opts.auth !== false;
  let result = await rawRequest<T & { error?: { code: string; message: string } }>(path, {
    method: opts.method,
    body: opts.body,
    token: withAuth ? session?.accessToken : null,
  });

  if (result.status === 401 && withAuth && session?.refreshToken) {
    const refreshed = await refreshSession();
    if (refreshed) {
      result = await rawRequest<T & { error?: { code: string; message: string } }>(path, {
        method: opts.method,
        body: opts.body,
        token: session?.accessToken,
      });
    } else {
      expireSession();
    }
  }

  if (result.status === 401 && withAuth) expireSession();

  if (result.status < 200 || result.status >= 300) {
    const err = (result.data as { error?: { code: string; message: string } } | null)?.error;
    throw new ApiRequestError(err?.code ?? 'common.server', err?.message ?? 'Request failed', result.status);
  }
  return result.data as T;
}

function expireSession(): void {
  if (session) {
    session = null;
    setApiSession(null);
    onSessionChange?.(null);
  }
}
