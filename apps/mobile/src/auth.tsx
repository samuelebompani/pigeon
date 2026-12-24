import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import type { Me, MePatchV2, RegisterPayload, SessionPayload } from '@pigeon/shared';
import { api, getApiSession } from './api';
import { ApiRequestError } from './data/http';
import { http, markLogout, onSessionChange, readStoredSession, SESSION_KEY } from './data/client';
import type { Session } from './data/http';
import { onAppVisible } from './lifecycle';
import { finishUnregisterPush, unregisterPush } from './push';
import { LANG_KEY } from './i18n';
import { storage } from './storage';

type AuthValue = {
  session: Session | null;
  booting: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, email: string | undefined, acceptTerms: boolean, displayName?: string) => Promise<string[]>;
  recover: (username: string, code: string, newPassword: string) => Promise<void>;
  requestEmailRecovery: (identifier: string) => Promise<void>;
  recoverWithEmail: (identifier: string, code: string, newPassword: string) => Promise<void>;
  pendingRecoveryCodes: string[] | null;
  clearPendingRecoveryCodes: () => void;
  logout: () => Promise<void>;
  applySession: (next: Session) => Promise<void>;
  updateUser: (patch: Partial<Pick<Me, 'username' | 'avatarEmoji' | 'avatarColor' | 'notifyMessages' | 'notifyPigeon' | 'readReceipts' | 'showLastSeen' | 'locale'>> & MePatchV2) => Promise<Me>;
  deleteAccount: (password: string) => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<string[] | null>(null);

  const persist = useCallback(async (next: Session | null, codes: string[] | null = null) => {
    http.setSession(next);
    setSessionState(next);
    setPendingRecoveryCodes(codes);
    if (next) await storage.set(SESSION_KEY, JSON.stringify(next));
    else await storage.remove(SESSION_KEY);
  }, []);

  /** Same login, newer profile: leaves the recovery codes on screen alone. */
  const updateSession = useCallback(async (next: Session) => {
    http.setSession(next);
    setSessionState(next);
    await storage.set(SESSION_KEY, JSON.stringify(next));
  }, []);

  // When the API client refreshes (or loses) the session, mirror it into state + storage.
  useEffect(() => {
    onSessionChange((next, change) => {
      // Signed out from afar, maybe because the phone was stolen: delete everything, as a chosen logout does.
      if (change === 'revoked') void markLogout();
      setSessionState(next);
      if (next) {
        // "adopted" means another tab has just stored exactly this.
        if (change !== 'adopted') void storage.set(SESSION_KEY, JSON.stringify(next));
      } else {
        void storage.remove(SESSION_KEY);
        setPendingRecoveryCodes(null);
      }
    });
    return () => onSessionChange(() => undefined);
  }, []);

  // Restore the stored session on boot. The app opens at once with the cached data: being offline, or a
  // server that is restarting, must never sign anybody out. Only a 401 does, through onSessionChange.
  useEffect(() => {
    let active = true;
    (async () => {
      const stored = await readStoredSession();
      if (!active) return;
      if (stored && !http.getSession()) {
        http.setSession(stored);
        setSessionState(stored);
      }
      setBooting(false);
      if (!stored) return;
      try {
        const { user } = await http.request<{ user: Me }>('/api/me');
        // The request may have rotated the tokens: keep the newest session.
        const latest = http.getSession();
        if (active && latest?.user.id === user.id) await updateSession({ ...latest, user });
      } catch {
        // tried again by the next request
      }
    })();
    return () => {
      active = false;
    };
  }, [updateSession]);

  // Signed out without a network: the phone may still be getting the old account's notifications.
  const signedOut = !booting && !session;
  useEffect(() => {
    if (!signedOut) return;
    void finishUnregisterPush();
    return onAppVisible((visible) => {
      if (visible) void finishUnregisterPush();
    });
  }, [signedOut]);

  // Web: signing out in one tab signs out all of them.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_KEY) return;
      void readStoredSession().then((next) => {
        http.setSession(next);
        setSessionState(next);
      });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const applySession = useCallback(
    async (next: Session) => {
      await persist(next);
    },
    [persist],
  );

  const login = useCallback(
    async (username: string, password: string) => {
      const next = await api<Session>('/api/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
        auth: false,
      });
      await persist(next);
    },
    [persist],
  );

  const register = useCallback(
    async (username: string, password: string, email: string | undefined, acceptTerms: boolean, displayName?: string) => {
      // The language chosen on this screen becomes the account's.
      const locale = await storage.get(LANG_KEY);
      const next = await api<RegisterPayload>('/api/auth/register', {
        method: 'POST',
        body: {
          username: username.trim(),
          password,
          acceptTerms,
          ...(locale === 'it' || locale === 'en' ? { locale } : {}),
          ...(displayName?.trim() ? { displayName: displayName.trim() } : {}),
          ...(email && email.trim() ? { email: email.trim() } : {}),
        },
        auth: false,
      });
      // Never persist recovery codes in the session storage: show them once.
      const { recoveryCodes, ...sessionPayload } = next;
      await persist(sessionPayload, recoveryCodes ?? []);
      return recoveryCodes ?? [];
    },
    [persist],
  );

  const recover = useCallback(
    async (username: string, code: string, newPassword: string) => {
      const next = await api<SessionPayload>('/api/auth/recover', {
        method: 'POST',
        body: { username: username.trim(), code, newPassword },
        auth: false,
      });
      await persist(next);
    },
    [persist],
  );

  const requestEmailRecovery = useCallback(async (identifier: string) => {
    await api('/api/auth/recover/request', {
      method: 'POST',
      body: { identifier: identifier.trim() },
      auth: false,
    });
  }, []);

  const recoverWithEmail = useCallback(
    async (identifier: string, code: string, newPassword: string) => {
      const next = await api<SessionPayload>('/api/auth/recover/email', {
        method: 'POST',
        body: { identifier: identifier.trim(), code: code.trim(), newPassword },
        auth: false,
      });
      await persist(next);
    },
    [persist],
  );

  const clearPendingRecoveryCodes = useCallback(() => {
    setPendingRecoveryCodes(null);
  }, []);

  const logout = useCallback(async () => {
    const current = session;
    // First of all: closing the app from here on must not leave messages behind.
    await markLogout();
    await unregisterPush().catch(() => undefined);
    if (current?.refreshToken) {
      try {
        await api('/api/auth/logout', {
          method: 'POST',
          body: { refreshToken: current.refreshToken },
          auth: false,
          timeoutMs: 5000,
        });
      } catch {
        // logging out locally is enough
      }
    }
    await persist(null);
  }, [session, persist]);

  const updateUser = useCallback<AuthValue['updateUser']>(
    async (patch) => {
      const { user } = await api<{ user: Me }>('/api/me', { method: 'PATCH', body: patch });
      // Read the freshest session (tokens may have been refreshed while the PATCH was in flight).
      const current = getApiSession() ?? session;
      if (current) await updateSession({ ...current, user });
      // A version 1 server says "done" to these and forgets them.
      if (http.isOldServer() && (['displayName', 'bio', 'theme', 'avatarMediaId'] as const).some((key) => key in patch)) {
        throw new ApiRequestError('common.unsupported', 'Not known to this server', 404);
      }
      return user;
    },
    [session, updateSession],
  );

  const deleteAccount = useCallback(
    async (password: string) => {
      await unregisterPush().catch(() => undefined);
      await api('/api/me', { method: 'DELETE', body: { password } });
      await markLogout();
      await persist(null);
    },
    [persist],
  );

  const value = useMemo(
    () => ({
      session,
      booting,
      login,
      register,
      recover,
      requestEmailRecovery,
      recoverWithEmail,
      pendingRecoveryCodes,
      clearPendingRecoveryCodes,
      logout,
      applySession,
      updateUser,
      deleteAccount,
    }),
    [session, booting, login, register, recover, requestEmailRecovery, recoverWithEmail, pendingRecoveryCodes, clearPendingRecoveryCodes, logout, applySession, updateUser, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
