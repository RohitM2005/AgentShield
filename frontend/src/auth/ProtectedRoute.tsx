import { Fragment, type ReactNode } from 'react';
import { ShieldOff } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { getDefaultRouteForRole, useAuth } from './AuthContext';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { DashboardLayout } from '../layouts/DashboardLayout';
import type { UserRole } from '../types/api';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { isAuthenticated, user, hasRole, authNotice, revision } = useAuth();
  const location = useLocation();

  if (!isAuthenticated || !user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location.pathname,
          notice:
            authNotice ?? 'Sign in with an ADMIN or APPROVER account to access the AgentShield console.',
        }}
      />
    );
  }

  if (allowedRoles && !hasRole(allowedRoles)) {
    const defaultHome = getDefaultRouteForRole(user.role);
    return (
      <DashboardLayout>
        <PageHeader
          breadcrumbs={['Console', 'Access Denied']}
          title="403 — Role Authorization Required"
          description="Your authenticated role does not permit access to this module."
        />
        <Card className="p-5 sm:p-6">
          <div role="alert" className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]">
                <ShieldOff className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-[#080808]">
                  Unauthorized Route ({location.pathname})
                </h2>
                <p className="mt-1 text-sm text-[#525252]">
                  Signed in as <span className="font-mono text-xs text-[#080808]">{user.email}</span>{' '}
                  with role <span className="font-mono text-xs text-[#080808]">{user.role}</span>.
                  Required role: <span className="font-mono text-xs">{allowedRoles.join(' or ')}</span>.
                </p>
              </div>
            </div>
            <Link
              to={defaultHome}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-[#080808] px-4 text-xs font-medium text-[#FFFFFF] hover:bg-[#171717]"
            >
              Return to Authorized Module
            </Link>
          </div>
        </Card>
      </DashboardLayout>
    );
  }

  return <Fragment key={`${revision}:${location.key}`}>{children}</Fragment>;
}
