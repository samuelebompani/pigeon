// Thin façade over the data layer's HTTP client. New screens should prefer the functions in data/actions.
import { http } from './data/client';
import type { RequestOptions, Session } from './data/http';

export { ApiRequestError } from './data/http';
export type { Session } from './data/http';

export function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return http.request<T>(path, opts);
}

export const getApiSession = (): Session | null => http.getSession();
export const setApiSession = (next: Session | null): void => http.setSession(next);
export const refreshSession = async (): Promise<boolean> => (await http.refresh()) === 'ok';
