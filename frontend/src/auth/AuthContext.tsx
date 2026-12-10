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
import { registerTokenProvider, registerUnauthorizedHandler } from '../api/client';
import { ApiClientError } from '../api/errors';
import type { AuthenticatedUser, UserRole } from '../types/api';

interface AuthSession {
  token: string | null;
  expiresAt: string | null;
  user: AuthenticatedUser | null;
}

interface AuthContextValue extends AuthSession {
  isAuthenticated: boolean;
  authNotice: string | null;
  hasRole: (allowedRoles: UserRole[]) => boolean;
  login: (email: string, password: string) => Promise<AuthenticatedUser>;
  logout: (notice?: string) => void;
  clearAuthNotice: () => void;
}

const EMPTY_SESSION: AuthSession = {
  token: null,
  expiresAt: null,
  user: null,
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
    setSession(EMPTY_SESSION);
    setAuthNotice(notice ?? null);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  useEffect(() => {
    registerTokenProvider(() => {
      if (!session.token || !isFutureTimestamp(session.expiresAt)) {
        return null;
      }
      return session.token;
    });
    return () => registerTokenProvider(() => null);
  }, [session.token, session.expiresAt]);

  useEffect(() => {
    registerUnauthorizedHandler((reason) => {
      logout(reason ?? 'Your session has expired. Please sign in again.');
    });
    return () => registerUnauthorizedHandler(null);
  }, [logout]);

  // Automatic client-side expiry cleanup timer matching server expiresAt.
  useEffect(() => {
    if (!session.token || !session.expiresAt) return;
    const msRemaining = Date.parse(session.expiresAt) - Date.now();
    if (Number.isNaN(msRemaining) || msRemaining <= 0) {
      logout('Your session has expired. Please sign in again.');
      return;
    }

    const timerId = window.setTimeout(() => {
      logout('Your session expired. Please sign in again.');
    }, msRemaining);

    return () => window.clearTimeout(timerId);
  }, [session.token, session.expiresAt, logout]);

  const login = useCallback(async (email: string, password: string): Promise<AuthenticatedUser> => {
    const result = await loginWithCredentials({ email, password });
    if (!isFutureTimestamp(result.expiresAt)) {
      throw new ApiClientError({
        kind: 'unauthorized',
        status: 401,
        code: 'EXPIRED_TOKEN',
        message: 'Server returned an already-expired session timestamp.',
        requestId: null,
        isNetworkError: false,
        isAuthError: true,
        isForbiddenError: false,
      });
    }

    setAuthNotice(null);
    setSession({
      token: result.token,
      expiresAt: result.expiresAt,
      user: result.user,
    });
    return result.user;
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
