import { CheckCircle2, Clock, PlayCircle, ShieldAlert, XCircle } from 'lucide-react';
import type { RequestStatus } from '../../types/api';

interface Step {
  key: string;
  label: string;
}

const APPROVAL_STEPS: Step[] = [
  { key: 'PENDING', label: 'Pending Review' },
  { key: 'DECISION', label: 'Approved / Rejected' },
  { key: 'EXECUTING', label: 'Atomic Claim' },
  { key: 'OUTCOME', label: 'Executed / Failed' },
];

export function LifecycleStepper({ status }: { status: RequestStatus }) {
  const isTerminalDeny = status === 'BLOCKED' || status === 'REJECTED' || status === 'EXPIRED' || status === 'FAILED';
  const activeIndex =
    status === 'PENDING'
      ? 0
      : status === 'APPROVED' || status === 'ALLOWED' || status === 'REJECTED' || status === 'EXPIRED'
        ? 1
        : status === 'EXECUTING'
          ? 2
          : status === 'EXECUTED' || status === 'FAILED'
            ? 3
            : 1;

  if (status === 'BLOCKED') {
    return (
      <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 font-mono text-xs text-[#B91C1C] break-words">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Blocked at Governance Gate (No Execution)</span>
      </div>
    );
  }

  return (
    <ol className="flex w-full flex-wrap items-center gap-2" aria-label="Request lifecycle">
      {APPROVAL_STEPS.map((step, idx) => {
        const done = idx < activeIndex || (idx === 3 && status === 'EXECUTED');
        const current = idx === activeIndex;
        const icon =
          done ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" aria-hidden="true" />
          ) : current && isTerminalDeny ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" aria-hidden="true" />
          ) : current ? (
            <PlayCircle className="h-3.5 w-3.5 shrink-0 text-[#080808]" aria-hidden="true" />
          ) : (
            <Clock className="h-3.5 w-3.5 shrink-0 text-[#737373]" aria-hidden="true" />
          );

        return (
          <li
            key={step.key}
            className={`inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
              current
                ? 'border-[#080808] bg-[#FFFFFF] font-medium text-[#080808]'
                : done
                  ? 'border-[#D9D9D6] bg-[#FFFFFF] text-[#080808]'
                  : 'border-[#D9D9D6] bg-[#F2F2EF] text-[#525252]'
            }`}
          >
            {icon}
            <span className="break-words">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
