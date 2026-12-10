import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { UserRole } from '../../types/api';
import { AgentShieldMark } from '../artwork/AgentShieldMark';
import { RoleBadge } from '../ui/Badge';
import { CONSOLE_NAV_ITEMS } from './navItems';

interface SidebarProps {
  role: UserRole;
  userEmail: string;
  expiresAt?: string | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  basePrefix?: string;
}

export function Sidebar({
  role,
  userEmail,
  expiresAt,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  basePrefix = '',
}: SidebarProps) {
  const visibleItems = CONSOLE_NAV_ITEMS.filter((item) => item.roles.includes(role));

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen, onCloseMobile]);

  const navContent = (isMobile: boolean) => (
    <div className="dark-surface flex h-full flex-col bg-[#080808] text-[#FFFFFF]">
      <div className="flex h-16 items-center justify-between border-b border-[#303030] px-4">
        <NavLink
          to="/"
          onClick={isMobile ? onCloseMobile : undefined}
          className="flex min-w-0 items-center gap-2.5 overflow-hidden"
        >
          <AgentShieldMark variant="light" className="h-7 w-7 shrink-0" />
          {(!collapsed || isMobile) && (
            <span className="truncate font-display text-base font-semibold tracking-tight text-[#FFFFFF]">
              AgentShield
            </span>
          )}
        </NavLink>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#B8B8B8] hover:bg-[#171717] hover:text-[#FFFFFF]"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-lg border border-[#303030] bg-[#171717] p-1.5 text-[#B8B8B8] transition-colors hover:border-[#737373] hover:text-[#FFFFFF] lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      <nav aria-label="Console modules" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleItems.map((item, idx) => {
          const Icon = item.icon;
          const targetPath = basePrefix ? `${basePrefix}` : item.to;
          return (
            <NavLink
              key={item.to}
              to={targetPath}
              end
              onClick={isMobile ? onCloseMobile : undefined}
              title={collapsed && !isMobile ? item.label : undefined}
              className={({ isActive }) => {
                const highlighted = basePrefix ? idx === 0 : isActive;
                return `flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150 ${
                  highlighted
                    ? 'border border-[#303030] bg-[#171717] font-medium text-[#FFFFFF] shadow-[inset_3px_0_0_#FFFFFF]'
                    : 'border border-transparent text-[#B8B8B8] hover:bg-[#171717]/75 hover:text-[#FFFFFF]'
                }`;
              }}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-[#303030] px-3 py-3">
        {!collapsed || isMobile ? (
          <div className="space-y-1.5 rounded-lg border border-[#303030] bg-[#171717] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11px] text-[#FFFFFF]">{userEmail}</span>
              <RoleBadge role={role} />
            </div>
            <p className="font-mono text-[10px] text-[#737373] truncate">
              {expiresAt ? `EXP: ${expiresAt}` : 'CONTRACT BASELINE v0.2.1'}
            </p>
          </div>
        ) : (
          <p className="text-center font-mono text-[10px] text-[#B8B8B8]">{role.slice(0, 3)}</p>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent collapsible sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[#303030] transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {navContent(false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div className="fixed inset-0 bg-[#080808]/65" onClick={onCloseMobile} />
          <aside className="relative z-10 h-full w-[264px] max-w-[85vw] border-r border-[#303030]">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
