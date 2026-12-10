import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { runtimeConfig } from '../api/config';
import { Sidebar } from '../components/navigation/Sidebar';
import { CONSOLE_NAV_ITEMS } from '../components/navigation/navItems';
import { TopBar } from '../components/navigation/TopBar';
import type { UserRole } from '../types/api';

interface DashboardLayoutProps {
  children: ReactNode;
  isPreview?: boolean;
  previewRole?: UserRole;
}

export function DashboardLayout({
  children,
  isPreview = false,
  previewRole = 'ADMIN',
}: DashboardLayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, expiresAt, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const activeRole: UserRole = isPreview ? previewRole : (user?.role ?? 'APPROVER');
  const activeEmail = isPreview ? 'unauthenticated-preview' : (user?.email ?? 'unauthenticated');
  const currentItem = CONSOLE_NAV_ITEMS.find((item) => location.pathname.startsWith(item.to));
  const sectionTitle = isPreview ? 'Component & Shell Preview' : (currentItem?.label ?? 'Console');

  function handleSignOut() {
    logout('You have signed out cleanly. Memory-only session cleared.');
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex min-h-screen w-full bg-[#F2F2EF] text-[#080808]">
      <Sidebar
        role={activeRole}
        userEmail={activeEmail}
        expiresAt={isPreview ? null : expiresAt}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        basePrefix={isPreview ? '/preview' : ''}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sectionTitle={sectionTitle}
          userEmail={activeEmail}
          userRole={activeRole}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onSignOut={isPreview ? undefined : handleSignOut}
          isPreview={isPreview}
        />

        {runtimeConfig.configError && (
          <div
            role="alert"
            className="flex items-center gap-2 border-b border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-2.5 text-xs font-medium text-[#B91C1C] sm:px-6"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{runtimeConfig.configError}</span>
          </div>
        )}

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
