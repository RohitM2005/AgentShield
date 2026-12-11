import type { Decision, RequestStatus } from '../../types/api';
import { StatusBadge } from './Badge';
import { inferredLifecycle } from './lifecycle';

export function LifecycleStepper({ decision, status }: { decision: Decision; status: RequestStatus }) {
  const path = inferredLifecycle(decision, status);
  return (
    <div className="space-y-2">
      <p className="text-xs text-[#525252]">Inferred from the original decision and current status. Verify history in correlated audit events.</p>
      {path ? (
        <ol className="flex flex-wrap items-center gap-2" aria-label="Inferred lifecycle path">
          {path.map((step, index) => (
            <li key={step} className="inline-flex items-center gap-2" aria-current={index === path.length - 1 ? 'step' : undefined}>
              {index > 0 && <span aria-hidden="true">→</span>}
              <StatusBadge status={step} />
            </li>
          ))}
        </ol>
      ) : <p className="text-xs text-[#525252]">Lifecycle unavailable for this decision and status.</p>}
      {status === 'BLOCKED' && path && <p className="text-xs text-[#525252]">No execution.</p>}
      {status === 'EXPIRED' && path && <p className="text-xs text-[#525252]">The current record does not establish whether approval preceded expiry.</p>}
    </div>
  );
}
