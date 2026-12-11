import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import type { RequestRecord } from '../../types/api';
import { formatUtcTimestamp } from '../../utils/format';
import { DecisionBadge, StatusBadge } from '../ui/Badge';
import { JsonViewer } from '../ui/JsonViewer';
import { LifecycleStepper } from '../ui/LifecycleStepper';
import { RiskScoreCell } from './RiskScoreCell';
import { useAuth } from '../../auth/AuthContext';
import { UUID_V4_PATTERN } from '../../api/validation';
import { useDialogFocus } from '../ui/useDialogFocus';

interface RequestDetailDrawerProps {
  request: RequestRecord | null;
  onClose: () => void;
  sourcePathLabel?: string;
  deadlineBadge?: ReactNode;
  footer?: ReactNode;
}

export function RequestDetailDrawer({
  request,
  onClose,
  sourcePathLabel = 'GET /api/requests',
  deadlineBadge,
  footer,
}: RequestDetailDrawerProps) {
  const id = useId();
  const overlay = useDialogFocus(Boolean(request), onClose);
  const { user } = useAuth();

  if (!request) return null;

  return createPortal(
    <div
      ref={overlay}
      className="fixed inset-0 z-50 flex justify-end bg-[#080808]/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby={id}
      onClick={onClose}
    >
      <aside
        data-dialog-panel
        tabIndex={-1}
        className="flex h-full w-full max-w-xl flex-col border-l border-[#D9D9D6] bg-[#FFFFFF] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#D9D9D6] px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#525252]">
              REQUEST RECORD DETAILS
            </p>
            <h2
              id={id}
              className="mt-0.5 font-mono text-sm font-semibold text-[#080808] break-all"
            >
              {request.id}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request details"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#525252] hover:bg-[#F2F2EF] hover:text-[#080808]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <DecisionBadge decision={request.decision} />
            <StatusBadge status={request.status} />
            <RiskScoreCell score={request.riskScore} showFullBand />
            {deadlineBadge}
          </div>

          <div className="rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4">
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-[#525252]">
              Inferred lifecycle
            </p>
            <LifecycleStepper decision={request.decision} status={request.status} />
            {user?.role === 'ADMIN' && UUID_V4_PATTERN.test(request.id) && (
              <Link className="mt-3 inline-block text-xs font-medium underline"
                to={`/app/audit?requestId=${encodeURIComponent(request.id)}`}>View correlated audit events</Link>
            )}
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Agent Identity</dt>
              <dd className="mt-1 font-mono text-[#080808] break-all">
                {request.agentCode
                  ? `${request.agentCode}${request.agentName ? ` (${request.agentName})` : ''}`
                  : request.agentId}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Agent UUID</dt>
              <dd className="mt-1 font-mono text-[#525252] break-all">{request.agentId}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Action</dt>
              <dd className="mt-1 font-mono font-semibold text-[#080808] break-all">
                {request.action}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Target Resource</dt>
              <dd className="mt-1 font-mono text-[#080808] break-all">{request.resource}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Created (UTC)</dt>
              <dd className="mt-1 font-mono text-[#080808]">
                {formatUtcTimestamp(request.createdAt)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10px] uppercase text-[#525252]">Approval Deadline</dt>
              <dd className="mt-1 font-mono text-[#080808]">
                {formatUtcTimestamp(request.expiresAt)}
              </dd>
            </div>
          </dl>

          <div className="space-y-2 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4">
            <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#525252]">
              Governance Explanation &amp; Risk Factors
            </h3>
            <p className="text-sm leading-relaxed text-[#080808] break-words">
              {request.explanation}
            </p>
            {request.riskFactors.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#525252]">
                {request.riskFactors.map((factor) => (
                  <li key={factor} className="break-words">
                    {factor}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#525252]">
                No risk factors recorded (early evaluation gate).
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4">
            <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#525252]">
              Submitted Reason (Sanitized)
            </h3>
            <p className="text-xs leading-relaxed text-[#080808] break-words">
              {request.reason || 'Redacted or empty.'}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-[#525252]">
              Parameters below reflect server-sanitized output from{' '}
              <code className="font-mono">{sourcePathLabel}</code>; redacted values are never
              reconstructed in the browser.
            </p>
            <JsonViewer title="Sanitized Request Params" data={request.params ?? {}} />
          </div>
        </div>

        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[#D9D9D6] bg-[#F2F2EF] px-4 py-3.5 sm:px-6">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}
