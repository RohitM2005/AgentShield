import { LogOut, Menu } from 'lucide-react';
import { EnvironmentBadge } from '../ui/EnvironmentBadge';
import { RoleBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import type { UserRole } from '../../types/api';

interface TopBarProps {
  sectionTitle: string;
  userEmail: string;
  userRole: UserRole;
  onOpenMobileMenu: () => void;
  onSignOut?: () => void;
  isPreview?: boolean;
}

export function TopBar({
  sectionTitle,
  userEmail,
  userRole,
  onOpenMobileMenu,
  onSignOut,
  isPreview = false,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-[#D9D9D6] bg-[#FFFFFF]/95 px-3 py-2 backdrop-blur-xs sm:gap-4 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] text-[#080808] hover:border-[#737373] lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <p className="truncate font-mono text-[10px] uppercase tracking-[0.08em] text-[#525252]">
            {isPreview ? 'UI SHELL PREVIEW' : 'GOVERNANCE CONSOLE'}
          </p>
          <p className="truncate font-display text-sm font-semibold text-[#080808]">
            {sectionTitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="hidden sm:block">
          <EnvironmentBadge />
        </div>
        <div className="sm:hidden">
          <EnvironmentBadge compact />
        </div>

        <div className="hidden items-center gap-2 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-2.5 py-1 md:flex">
          <span className="max-w-[160px] truncate text-xs font-medium text-[#080808]">
            {userEmail}
          </span>
          <RoleBadge role={userRole} />
        </div>

        <div className="md:hidden">
          <RoleBadge role={userRole} />
        </div>

        {onSignOut && (
          <Button variant="ghost" size="sm" onClick={onSignOut} aria-label="Sign out">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        )}
      </div>
    </header>
  );
}
