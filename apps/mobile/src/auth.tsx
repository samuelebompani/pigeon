import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Me, RegisterPayload, SessionPayload } from '@pigeon/shared';
import { api, getApiSession, setApiSession, setSessionChangeHandler, type Session } from './api';
import { unregisterPush } from './push';
import { storage } from './storage';

const SESSION_KEY = 'pigeon.session';

type AuthValue = {
  session: Session | null;
  booting: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, email: string | undefined, acceptTerms: boolean) => Promise<string[]>;
  recover: (username: string, code: string, newPassword: string) => Promise<void>;
  requestEmailRecovery: (identifier: string) => Promise<void>;
  recoverWithEmail: (identifier: string, code: string, newPassword: string) => Promise<void>;
  pendingRecoveryCodes: string[] | null;
  clearPendingRecoveryCodes: () => void;
  logout: () => Promise<void>;
  applySession: (next: Session) => Promise<void>;
  updateUser: (patch: Partial<Pick<Me, 'username' | 'avatarEmoji' | 'avatarColor' | 'notifyMessages' | 'notifyPigeon' | 'readReceipts' | 'showLastSeen' | 'locale'>>) => Promise<Me>;
  deleteAccount: (password: string) => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<string[] | null>(null);

  const persist = useCallback(async (next: Session | null) => {
    setApiSession(next);
    setSessionState(next);
    setPendingRecoveryCodes(null);
    if (next) await storage.set(SESSION_KEY, JSON.stringify(next));
    else await storage.remove(SESSION_KEY);
  }, []);

  // When the API client refreshes (or loses) the session, mirror it into state + storage.
  useEffect(() => {
    setSessionChangeHandler((next) => {
      setApiSession(next);
      setSessionState(next);
      if (next) void storage.set(SESSION_KEY, JSON.stringify(next));
      else {
        void storage.remove(SESSION_KEY);
        setPendingRecoveryCodes(null);
      }
    });
    return () => setSessionChangeHandler(() => undefined);
  }, []);

  // Restore the stored session on boot.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await storage.get(SESSION_KEY);
        if (!raw) return;
        const stored = JSON.parse(raw) as Session;
        if (!stored?.accessToken || !stored?.refreshToken || !stored?.user) return;
        setApiSession(stored);
        if (!active) return;
        setSessionState(stored);
        // Validate the token (auto-refreshes if needed) and refresh the user profile.
        try {
          const { user } = await api<{ user: Me }>('/api/me');
          if (!active) return;
          // api() may have rotated the tokens during the /me call: keep the newest session.
          const latest = getApiSession() ?? stored;
          await persist({ ...latest, user });
        } catch {
          if (active) await persist(null);
        }
      } catch {
        await persist(null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [persist]);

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
    async (username: string, password: string, email: string | undefined, acceptTerms: boolean) => {
      const next = await api<RegisterPayload>('/api/auth/register', {
        method: 'POST',
        body: {
          username: username.trim(),
          password,
          acceptTerms,
          ...(email && email.trim() ? { email: email.trim() } : {}),
        },
        auth: false,
      });
      // Never persist recovery codes in the session storage: show them once.
      const { recoveryCodes, ...sessionPayload } = next;
      await persist(sessionPayload);
      setPendingRecoveryCodes(recoveryCodes ?? []);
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
    await unregisterPush().catch(() => undefined);
    if (current?.refreshToken) {
      try {
        await api('/api/auth/logout', {
          method: 'POST',
          body: { refreshToken: current.refreshToken },
          auth: false,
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
      if (current) await persist({ ...current, user });
      return user;
    },
    [session, persist],
  );

  const deleteAccount = useCallback(
    async (password: string) => {
      await unregisterPush().catch(() => undefined);
      await api('/api/me', { method: 'DELETE', body: { password } });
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
