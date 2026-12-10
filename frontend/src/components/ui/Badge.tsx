import type { AgentStatus, Decision, PolicyEffect, RequestStatus, Sensitivity, UserRole } from '../../types/api';

interface SemanticStyle {
  dot: string;
  badge: string;
}

const DECISION_STYLES: Record<Decision, SemanticStyle> = {
  ALLOW: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  BLOCK: {
    dot: 'bg-[#EF4444]',
    badge: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]',
  },
  HUMAN_APPROVAL: {
    dot: 'bg-[#EAB308]',
    badge: 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]',
  },
};

const STATUS_STYLES: Record<RequestStatus | AgentStatus, SemanticStyle> = {
  ACTIVE: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  DISABLED: {
    dot: 'bg-[#737373]',
    badge: 'border-[#D9D9D6] bg-[#F2F2EF] text-[#525252]',
  },
  ALLOWED: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  APPROVED: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  EXECUTED: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  PENDING: {
    dot: 'bg-[#EAB308]',
    badge: 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]',
  },
  EXECUTING: {
    dot: 'bg-[#EAB308]',
    badge: 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]',
  },
  EXPIRED: {
    dot: 'bg-[#EAB308]',
    badge: 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]',
  },
  BLOCKED: {
    dot: 'bg-[#EF4444]',
    badge: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]',
  },
  REJECTED: {
    dot: 'bg-[#EF4444]',
    badge: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]',
  },
  FAILED: {
    dot: 'bg-[#EF4444]',
    badge: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]',
  },
};

export function DecisionBadge({ decision }: { decision: Decision }) {
  const style = DECISION_STYLES[decision];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {decision}
    </span>
  );
}

export function StatusBadge({ status }: { status: RequestStatus | AgentStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {status}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span className="inline-flex items-center rounded-md border border-[#303030] bg-[#171717] px-2 py-0.5 font-mono text-[11px] font-medium text-[#FFFFFF]">
      {role}
    </span>
  );
}

export function DualDotIndicator({ active = true }: { active?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      <span className={`h-2 w-2 rounded-full ${active ? 'bg-[#080808]' : 'bg-[#737373]'}`} />
      <span className="h-2 w-2 rounded-full border border-[#737373] bg-transparent" />
    </span>
  );
}

const POLICY_EFFECT_STYLES: Record<PolicyEffect, SemanticStyle> = {
  ALLOW_WITH_LOG: {
    dot: 'bg-[#22C55E]',
    badge: 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]',
  },
  REQUIRE_APPROVAL: {
    dot: 'bg-[#EAB308]',
    badge: 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]',
  },
  BLOCK: {
    dot: 'bg-[#EF4444]',
    badge: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]',
  },
};

export function PolicyEffectBadge({ effect }: { effect: PolicyEffect }) {
  const style = POLICY_EFFECT_STYLES[effect];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {effect}
    </span>
  );
}

export function SensitivityBadge({ sensitivity }: { sensitivity: Sensitivity }) {
  return (
    <span className="inline-flex items-center rounded-md border border-[#D9D9D6] bg-[#F2F2EF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#080808]">
      {sensitivity}
    </span>
  );
}
