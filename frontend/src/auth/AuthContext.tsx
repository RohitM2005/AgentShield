import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { loginWithCredentials } from '../api/auth';
import { ObsoleteRequest, registerUnauthorizedHandler } from '../api/client';
import { sessionBoundary } from './session';
import type { AuthenticatedUser, UserRole } from '../types/api';

interface AuthSession {
  token: string | null;
  expiresAt: string | null;
  user: AuthenticatedUser | null;
  revision: number;
}

interface AuthContextValue extends AuthSession {
  isAuthenticated: boolean;
  authNotice: string | null;
  hasRole: (allowedRoles: UserRole[]) => boolean;
  login: (email: string, password: string, signal?: AbortSignal) => Promise<void>;
  logout: (notice?: string) => void;
  clearAuthNotice: () => void;
}

const EMPTY_SESSION: AuthSession = {
  token: null,
  expiresAt: null,
  user: null,
  revision: 0,
};

const AuthContext = createContext<AuthContextValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function getDefaultRouteForRole(role: UserRole): string {
  return role === 'APPROVER' ? '/app/approvals' : '/app/overview';
}

// eslint-disable-next-line react-refresh/only-export-components
export function canRoleAccessPath(role: UserRole, pathname: string): boolean {
  if (role === 'ADMIN') {
    return pathname.startsWith('/app/');
  }
  return pathname === '/app/approvals' || pathname.startsWith('/app/approvals/');
}

function isFutureTimestamp(isoUtc: string | null): boolean {
  if (!isoUtc) return false;
  const parsed = Date.parse(isoUtc);
  return !Number.isNaN(parsed) && parsed > Date.now();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Strictly in-memory session; never stored in localStorage, sessionStorage, or cookies.
  const [session, setSession] = useState<AuthSession>(EMPTY_SESSION);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const logout = useCallback((notice?: string) => {
    sessionBoundary.rotate();
    setSession(EMPTY_SESSION);
    setAuthNotice(notice ?? null);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler((reason) => {
      logout(reason ?? 'Your session has expired. Please sign in again.');
    });
    return () => {
      registerUnauthorizedHandler(null);
      sessionBoundary.rotate();
    };
  }, [logout]);

  // Automatic client-side expiry cleanup timer matching server expiresAt.
  useEffect(() => {
    if (!session.token || !session.expiresAt) return;
    const generation = sessionBoundary.generation;
    const msRemaining = Date.parse(session.expiresAt) - Date.now();
    if (Number.isNaN(msRemaining) || msRemaining <= 0) {
      logout('Your session has expired. Please sign in again.');
      return;
    }

    let timerId: number;
    const check = () => {
      if (generation !== sessionBoundary.generation) return;
      const remaining = Date.parse(session.expiresAt ?? '') - Date.now();
      if (remaining <= 0) logout('Your session expired. Please sign in again.');
      else timerId = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    };
    check();
    return () => window.clearTimeout(timerId);
  }, [session.token, session.expiresAt, session.revision, logout]);

  const login = useCallback(async (email: string, password: string, signal?: AbortSignal) => {
    const generation = sessionBoundary.rotate();
    setSession(EMPTY_SESSION);
    const result = await loginWithCredentials({ email, password }, signal);
    if (signal?.aborted || !sessionBoundary.activate(generation, result.token, result.expiresAt)) {
      throw new ObsoleteRequest();
    }

    setAuthNotice(null);
    setSession({
      token: result.token,
      expiresAt: result.expiresAt,
      user: result.user,
      revision: sessionBoundary.revision,
    });
  }, []);

  const hasRole = useCallback(
    (allowedRoles: UserRole[]) => {
      if (!session.user || !isFutureTimestamp(session.expiresAt)) return false;
      return allowedRoles.includes(session.user.role);
    },
    [session.user, session.expiresAt],
  );

  const isAuthenticated = Boolean(
    session.token && session.user && isFutureTimestamp(session.expiresAt),
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...session,
      isAuthenticated,
      authNotice,
      hasRole,
      login,
      logout,
      clearAuthNotice,
    }),
    [session, isAuthenticated, authNotice, hasRole, login, logout, clearAuthNotice],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
