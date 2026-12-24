// Account calls that no other screen needs. They live here so screens never talk to the API themselves.
import { useMemo } from 'react';
import type { AdminServer, AdminStats, Me, RecoveryCodesPayload, RecoveryCodesStatus, SessionInfo, SessionPayload } from '@pigeon/shared';
import { api, getApiSession } from '../api';
import { useAuth } from '../auth';
import { chats } from '../data';

type Export = Record<string, unknown> & { blockedUsers?: Array<{ username: string }> };
/** Counters of version 2, next to the older shape. */
export type AdminStatsV2 = AdminStats & {
  groups?: { total: number; members: number }; media?: { files: number; bytes: number; freeBytes: number };
  polls?: number; postcards?: number; secretChats?: number; webPush?: number;
};

const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
const exportData = () => api<Export>('/api/me/export', { timeoutMs: 60_000 });

export const account = {
  sessions: async () => (await api<{ sessions: SessionInfo[] }>('/api/me/sessions')).sessions,
  revokeSession: (id: number) => api(`/api/me/sessions/${id}`, { method: 'DELETE' }),
  revokeOthers: () => post('/api/me/sessions/revoke-others'),
  recoveryCodes: () => api<RecoveryCodesStatus>('/api/me/recovery-codes'),
  newRecoveryCodes: (password: string) => post<RecoveryCodesPayload>('/api/me/recovery-codes', { password }),
  export: exportData,
  /** The server has no list of blocked people: the export is the only place that names them. */
  blocked: async () => (await exportData()).blockedUsers?.map((b) => b.username) ?? [],
  unblock: async (username: string) => {
    const { result } = await chats.findUser(username);
    if (result?.chat) await chats.unblock(result.chat.id);
  },
  adminStats: () => api<AdminStatsV2>('/api/admin/stats'),
  adminServer: () => api<AdminServer>('/api/admin/server'),
};

/** Calls that also change the session kept on this device. */
export function useAccount() {
  const { applySession } = useAuth();
  return useMemo(() => {
    const keep = async (user: Me) => {
      const session = getApiSession();
      if (session) await applySession({ ...session, user });
    };
    return {
      /** Signs out the other devices and gives this one new tokens. */
      changePassword: async (currentPassword: string, newPassword: string) =>
        applySession(await post<SessionPayload>('/api/me/password', { currentPassword, newPassword })),
      /** An empty address removes it. */
      changeEmail: async (email: string, password: string) =>
        keep((await post<{ user: Me }>('/api/me/email', { email, password })).user),
      acceptTerms: async () => {
        await keep((await post<{ user: Me }>('/api/me/terms', { accept: true })).user);
        await chats.refreshHome();
      },
    };
  }, [applySession]);
}
