import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Info,
  LockKeyhole,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { normalizeApiError, type NormalizedApiError } from '../api/errors';
import { runtimeConfig } from '../api/config';
import {
  canRoleAccessPath,
  getDefaultRouteForRole,
  useAuth,
} from '../auth/AuthContext';
import { AgentShieldMark } from '../components/artwork/AgentShieldMark';
import { ContourWaves } from '../components/artwork/ContourWaves';
import { MetallicSphere } from '../components/artwork/MetallicSphere';
import { Button } from '../components/ui/Button';
import { EnvironmentBadge } from '../components/ui/EnvironmentBadge';

interface LoginLocationState {
  from?: string;
  notice?: string;
}

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, user, login, authNotice, clearAuthNotice } = useAuth();
  const state = (location.state as LoginLocationState | null) ?? null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<NormalizedApiError | null>(null);

  // Prevent redirect loop & bounce already-authenticated users to their authorized home.
  if (isAuthenticated && user) {
    const requestedFrom = state?.from;
    const destination =
      requestedFrom && canRoleAccessPath(user.role, requestedFrom)
        ? requestedFrom
        : getDefaultRouteForRole(user.role);
    return <Navigate to={destination} replace />;
  }

  function validateForm(): string | null {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      return 'Enter your administrator or approver email address.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Enter a valid email address format (for example, admin@agentshield.local).';
    }
    if (!password) {
      return 'Enter your password.';
    }
    if (password.length < 8) {
      return 'Password must be at least 8 characters.';
    }
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    setApiError(null);
    clearAuthNotice();

    const error = validateForm();
    if (error) {
      setValidationError(error);
      return;
    }

    setValidationError(null);
    setLoading(true);

    try {
      const authenticatedUser = await login(email, password);
      const requestedFrom = state?.from;
      const target =
        requestedFrom && canRoleAccessPath(authenticatedUser.role, requestedFrom)
          ? requestedFrom
          : getDefaultRouteForRole(authenticatedUser.role);
      navigate(target, { replace: true });
    } catch (err) {
      setApiError(normalizeApiError(err));
    } finally {
      setLoading(false);
    }
  }

  const activeNotice = authNotice ?? state?.notice ?? null;

  return (
    <div className="grid min-h-screen w-full grid-cols-1 lg:grid-cols-2">
      {/* Left dark monochrome artwork pane */}
      <section className="dark-surface relative flex min-w-0 flex-col justify-between overflow-hidden bg-[#080808] px-4 py-6 text-[#FFFFFF] sm:px-8 sm:py-8 lg:px-14 lg:py-12">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 22%, rgba(184,184,184,0.22) 0%, rgba(23,23,23,0.45) 45%, rgba(8,8,8,1) 82%)',
          }}
          aria-hidden="true"
        />
        <ContourWaves className="pointer-events-none absolute inset-x-0 bottom-0 h-36 w-full opacity-65 sm:h-48 lg:h-56" />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2.5 text-sm font-medium text-[#FFFFFF]">
            <AgentShieldMark variant="light" className="h-7 w-7 shrink-0" />
            <span className="font-display text-lg font-semibold tracking-tight">AgentShield</span>
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#FFFFFF]/25 px-3 py-1.5 text-xs text-[#B8B8B8] transition-colors hover:border-[#FFFFFF] hover:text-[#FFFFFF]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Back to overview
          </Link>
        </div>

        <div className="relative z-10 my-6 flex flex-col items-center text-center sm:my-8 lg:my-0">
          <MetallicSphere size="compact" />
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-[#B8B8B8] sm:mt-6 sm:text-[11px]">
            GOVERNANCE GATEWAY ACCESS
          </p>
          <h1 className="mt-2 max-w-md font-display text-2xl font-semibold tracking-tight text-[#FFFFFF] sm:mt-3 sm:text-3xl">
            Intelligence. Under control.
          </h1>
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#B8B8B8] sm:mt-3 sm:text-sm">
            Human administrators and approvers verify high-risk AI agent proposals before sandbox
            execution is permitted.
          </p>
        </div>

        <div className="relative z-10 hidden grid-cols-1 gap-3 border-t border-[#303030] pt-5 text-xs text-[#B8B8B8] sm:grid sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#FFFFFF]" aria-hidden="true" />
            <span>Short-lived JWT stored in memory only during MVP (no persistent browser tokens).</span>
          </div>
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#FFFFFF]" aria-hidden="true" />
            <span>Role-enforced on the backend for ADMIN and APPROVER endpoints.</span>
          </div>
        </div>
      </section>

      {/* Right light Ivory/White authentication form pane */}
      <section className="flex min-w-0 flex-col justify-center bg-[#F2F2EF] px-4 py-8 sm:px-10 sm:py-10 lg:px-16">
        <div className="mx-auto w-full max-w-md rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-5 sm:p-8">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#525252]">
                CONSOLE SIGN IN
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-[#080808] sm:text-2xl">
                Operator Authentication
              </h2>
            </div>
            <EnvironmentBadge compact />
          </div>

          {runtimeConfig.configError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3.5 py-3 text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{runtimeConfig.configError}</span>
            </div>
          )}

          {activeNotice && !apiError && !validationError && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3.5 text-xs text-[#080808]"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#525252]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium break-words">{activeNotice}</p>
                {state?.from && (
                  <p className="mt-0.5 font-mono text-[11px] text-[#525252] break-all">
                    Protected route requested: {state.from}
                  </p>
                )}
              </div>
            </div>
          )}

          {validationError && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3.5 py-3 text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{validationError}</span>
            </div>
          )}

          {apiError && (
            <div
              role="alert"
              aria-live="assertive"
              className={`mb-5 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-xs ${
                apiError.isNetworkError
                  ? 'border-[#EAB308]/50 bg-[#EAB308]/12 text-[#854D0E]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/8 text-[#B91C1C]'
              }`}
            >
              {apiError.isNetworkError ? (
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0 space-y-1">
                <p className="font-semibold">
                  {apiError.isNetworkError
                    ? 'Server Unavailable'
                    : apiError.isAuthError
                      ? 'Authentication Failed'
                      : `Request Error (${apiError.code})`}
                </p>
                <p className="leading-relaxed break-words">{apiError.message}</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-[#080808]">
                Work Email
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                placeholder="admin@agentshield.local"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3.5 text-sm text-[#080808] placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-60"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-[#080808]">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  placeholder="Minimum 8 characters"
                  className="h-11 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] pl-3.5 pr-11 text-sm text-[#080808] placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-60"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute top-1/2 right-1.5 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[#525252] hover:bg-[#D9D9D6]/40 hover:text-[#080808]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              disabled={Boolean(runtimeConfig.configError)}
              className="min-h-[44px] w-full"
            >
              {loading ? 'Authenticating...' : 'Sign In to Console'}
            </Button>
          </form>

          <div className="mt-6 space-y-2 border-t border-[#D9D9D6] pt-4 text-xs text-[#525252]">
            <p className="break-words">
              Endpoint: <code className="font-mono text-[11px] break-all">{runtimeConfig.baseUrl || '(unconfigured)'}/auth/login</code>
            </p>
            <p>
              Memory-only JWT session: refreshing the browser clears authentication and requires
              signing in again.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
