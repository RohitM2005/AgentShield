import {
  Activity,
  Bot,
  CheckSquare,
  FileText,
  LayoutDashboard,
  ScrollText,
  Terminal,
} from 'lucide-react';
import type { UserRole } from '../../types/api';

export interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

export const CONSOLE_NAV_ITEMS: NavItem[] = [
  { to: '/app/overview', label: 'Security Overview', icon: LayoutDashboard, roles: ['ADMIN'] },
  { to: '/app/agents', label: 'Agent Management', icon: Bot, roles: ['ADMIN'] },
  { to: '/app/requests', label: 'Action Requests', icon: Activity, roles: ['ADMIN'] },
  { to: '/app/approvals', label: 'Approval Center', icon: CheckSquare, roles: ['ADMIN', 'APPROVER'] },
  { to: '/app/audit', label: 'Audit Logs', icon: ScrollText, roles: ['ADMIN'] },
  { to: '/app/policies', label: 'Policies (Read-Only)', icon: FileText, roles: ['ADMIN'] },
  { to: '/app/playground', label: 'Agent Playground', icon: Terminal, roles: ['ADMIN'] },
];
