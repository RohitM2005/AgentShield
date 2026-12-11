import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Clock, FileCode2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useViewLifetime } from '../../auth/useViewLifetime';
import {
  getControlledFileSandbox,
  listControlledFileRequests,
  listPendingControlledFileRequests,
  reconcileControlledFileExecution,
  retireControlledFileSandbox,
  submitControlledFileApprovalDecision,
} from '../../api/controlledFiles';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import type {
  ApprovalAction,
  ControlledFileRequestRecord,
  ControlledFileSandboxState,
} from '../../types/api';
import { formatUtcTimestamp, getRemainingDeadlineInfo } from '../../utils/format';
import { useDebouncedValue } from '../../utils/useDebouncedValue';
import { Button } from '../ui/Button';
import { DataTable, type TableColumn } from '../ui/DataTable';
import { ErrorState } from '../ui/ErrorState';
import { FilterBar } from '../ui/FilterBar';
import { Modal } from '../ui/Modal';
import { Pagination } from '../ui/Pagination';
import { useToast } from '../ui/Toast';

interface ControlledDecisionTarget {
  request: ControlledFileRequestRecord;
  action: ApprovalAction;
}

export function ControlledFileApprovalsPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { pushToast } = useToast();
  const captureView = useViewLifetime();

  const [pending, setPending] = useState<ControlledFileRequestRecord[]>([]);
  const [executing, setExecuting] = useState<ControlledFileRequestRecord[]>([]);
  const [sandbox, setSandbox] = useState<ControlledFileSandboxState | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<ControlledDecisionTarget | null>(null);
  const [comment, setComment] = useState('');
  const [commentValidation, setCommentValidation] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<NormalizedApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [retireModalOpen, setRetireModalOpen] = useState(false);
  const [retireReason, setRetireReason] = useState('');
  const [retireError, setRetireError] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const seqRef = useRef(0);

  const fetchAll = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++seqRef.current;
      setLoading(true);
      setError(null);
      try {
        const pendingRes = await listPendingControlledFileRequests({
          page,
          size,
          search: debouncedSearch,
          signal,
        });
        if (seq !== seqRef.current) return;
        setPending(pendingRes.items);
        setTotal(pendingRes.total);

        const [sandboxRes, execRes] = await Promise.allSettled([
          getControlledFileSandbox(signal),
          isAdmin ? listControlledFileRequests({ page: 0, size: 20, status: 'EXECUTING', signal }) : Promise.resolve(null),
        ]);
        if (seq !== seqRef.current) return;
        setSandbox(sandboxRes.status === 'fulfilled' ? sandboxRes.value : null);
        if (execRes.status === 'fulfilled' && execRes.value) {
          setExecuting(execRes.value.items);
        } else if (!isAdmin) {
          setExecuting([]);
        }
        setNowMs(Date.now());
      } catch (err) {
        if (signal?.aborted || seq !== seqRef.current) return;
        setError(normalizeApiError(err));
      } finally {
        if (!signal?.aborted && seq === seqRef.current) {
          setLoading(false);
        }
      }
    },
    [page, size, debouncedSearch, isAdmin],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchAll(controller.signal);
    return () => controller.abort();
  }, [fetchAll]);

  useEffect(() => {
    if (pending.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pending]);

  async function handleDecisionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decisionTarget || submitting) return;
    if (comment.length < 2 || comment.length > 500) {
      setCommentValidation('Reviewer comment is required and must be 2 to 500 characters.');
      return;
    }
    const view = captureView();
    setCommentValidation(null);
    setDecisionError(null);
    setSubmitting(true);
    try {
      const updated = await submitControlledFileApprovalDecision(
        decisionTarget.request,
        { decision: decisionTarget.action, comment },
        view.signal,
      );
      if (!view.isCurrent()) return;
      setDecisionTarget(null);
      setComment('');
      pushToast({
        tone: decisionTarget.action === 'APPROVE' ? 'success' : 'neutral',
        title: `Controlled-file request ${updated.status}`,
        message: `${updated.action} on ${updated.resourceId} (rev ${updated.expectedRevision}).`,
      });
      void fetchAll(view.signal);
    } catch (err) {
      if (!view.isCurrent()) return;
      setDecisionError(normalizeApiError(err));
    } finally {
      if (view.isCurrent()) setSubmitting(false);
    }
  }

  async function handleReconcile(req: ControlledFileRequestRecord) {
    if (!req.execution || reconcilingId) return;
    const view = captureView();
    setReconcilingId(req.execution.executionId);
    try {
      const updated = await reconcileControlledFileExecution(req.execution.executionId, view.signal);
      if (!view.isCurrent()) return;
      pushToast({
        tone: updated.status === 'EXECUTED' ? 'success' : 'neutral',
        title: `Execution reconciled (${updated.status})`,
        message: `Worker receipt verified for ${updated.resourceId}.`,
      });
      void fetchAll(view.signal);
    } catch (err) {
      if (!view.isCurrent()) return;
      const normalized = normalizeApiError(err);
      pushToast({
        tone: 'error',
        title: `Reconciliation blocked (${normalized.code})`,
        message: normalized.message,
      });
    } finally {
      if (view.isCurrent()) setReconcilingId(null);
    }
  }

  async function handleRetireSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sandbox || submitting) return;
    if (retireReason.trim().length < 2 || retireReason.length > 500) {
      setRetireError('Retirement reason must be 2 to 500 characters.');
      return;
    }
    const view = captureView();
    setRetireError(null);
    setSubmitting(true);
    try {
      const updated = await retireControlledFileSandbox(
        sandbox.sandboxInstanceId,
        { reason: retireReason.trim() },
        view.signal,
      );
      if (!view.isCurrent()) return;
      setRetireModalOpen(false);
      setRetireReason('');
      pushToast({
        tone: 'neutral',
        title: 'Controlled-file sandbox retired',
        message: `Sandbox ${updated.sandboxInstanceId.slice(0, 8)}… marked RETIRED.`,
      });
      void fetchAll(view.signal);
    } catch (err) {
      if (!view.isCurrent()) return;
      setRetireError(normalizeApiError(err).message);
    } finally {
      if (view.isCurrent()) setSubmitting(false);
    }
  }

  const columns: TableColumn<ControlledFileRequestRecord>[] = [
    {
      key: 'id',
      header: 'Request ID',
      render: (req) => (
        <div className="min-w-0">
          <p className="font-mono text-xs font-medium text-[#080808]" title={req.id}>
            {req.id.slice(0, 8)}…
          </p>
          <p className="font-mono text-[10px] text-[#737373]" title={req.canonicalHash}>
            sha256:{req.canonicalHash.slice(0, 10)}…
          </p>
        </div>
      ),
    },
    {
      key: 'agent',
      header: 'Agent',
      render: (req) => (
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold text-[#080808]">
            {req.agentCode ?? `${req.agentId.slice(0, 8)}…`}
          </p>
          {req.agentName && <p className="text-[11px] text-[#525252]">{req.agentName}</p>}
        </div>
      ),
    },
    {
      key: 'operation',
      header: 'Action & Fixture',
      render: (req) => (
        <div>
          <p className="font-mono text-xs font-medium text-[#080808]">{req.action}</p>
          <p className="font-mono text-[11px] text-[#525252]">
            {req.resourceId} · rev {req.expectedRevision}
          </p>
          <p className="font-mono text-[10px] text-[#737373]" title={req.sandboxInstanceId}>
            sandbox {req.sandboxInstanceId.slice(0, 8)}…
          </p>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (req) => <p className="max-w-xs text-xs text-[#303030] break-words">{req.reason}</p>,
    },
    {
      key: 'expiresAt',
      header: 'Deadline',
      render: (req) => {
        const deadline = getRemainingDeadlineInfo(req.expiresAt, nowMs);
        return (
          <div className="space-y-0.5">
            <p className="font-mono text-[11px] text-[#080808] tabular-nums">
              {formatUtcTimestamp(req.expiresAt)}
            </p>
            <p className={`inline-flex items-center gap-1 font-mono text-[10px] ${deadline.isExpired ? 'text-[#B91C1C]' : 'text-[#854D0E]'}`}>
              <Clock className="h-3 w-3" aria-hidden="true" />
              {deadline.label}
            </p>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Review Actions',
      align: 'right',
      render: (req) => {
        const deadline = getRemainingDeadlineInfo(req.expiresAt, nowMs);
        const disabled = submitting || deadline.isExpired || req.status !== 'PENDING';
        return (
          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={disabled}
              onClick={() => {
                setDecisionTarget({ request: req, action: 'APPROVE' });
                setComment('');
                setCommentValidation(null);
                setDecisionError(null);
              }}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Approve
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={disabled}
              onClick={() => {
                setDecisionTarget({ request: req, action: 'REJECT' });
                setComment('');
                setCommentValidation(null);
                setDecisionError(null);
              }}
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {sandbox && (
        <div className="rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <FileCode2 className="h-4 w-4 text-[#080808]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#080808]">
                  Windows Controlled-File Sandbox
                </h2>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                    sandbox.status === 'ACTIVE'
                      ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]'
                      : 'border-[#D9D9D6] bg-[#F2F2EF] text-[#525252]'
                  }`}
                >
                  {sandbox.status}
                </span>
                <span className="font-mono text-[11px] text-[#525252]">
                  {sandbox.workerConnected ? 'Pipe connected' : 'Worker disconnected'}
                </span>
              </div>
              <p className="font-mono text-xs text-[#525252] break-all">
                sandboxInstanceId: {sandbox.sandboxInstanceId}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void fetchAll()} disabled={loading || submitting}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </Button>
              {isAdmin && sandbox.status === 'ACTIVE' && (
                <Button size="sm" variant="danger" onClick={() => { setRetireModalOpen(true); setRetireError(null); }}>
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  Retire Sandbox
                </Button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {sandbox.fixtures.map((f) => (
              <div key={f.fixtureId} className="rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#080808]">{f.resourceId}</span>
                  <span className="font-mono text-[11px] text-[#303030]">
                    rev {f.currentRevision} · {f.present ? 'present' : 'deleted'}
                  </span>
                </div>
                {f.reserved && (
                  <p className="mt-1 font-mono text-[11px] text-[#854D0E]">
                    Reserved by execution {f.reservedExecutionId?.slice(0, 8)}…
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdmin && executing.length > 0 && (
        <div className="rounded-xl border border-[#EAB308]/50 bg-[#EAB308]/8 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#854D0E]">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span>In-Flight / Uncertain Controlled-File Claims Requiring Reconciliation</span>
          </div>
          <div className="space-y-2">
            {executing.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-2 rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-mono font-semibold text-[#080808]">
                    {req.action} · {req.resourceId} (expected rev {req.expectedRevision})
                  </p>
                  <p className="font-mono text-[11px] text-[#525252] break-all">
                    executionId: {req.execution?.executionId ?? 'pending'} · outcome: {req.execution?.receiptOutcome ?? 'IN_PROGRESS'} · {req.execution?.reasonCode ?? 'AWAITING_RECEIPT'}
                  </p>
                </div>
                {req.execution && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={reconcilingId === req.execution.executionId}
                    onClick={() => void handleReconcile(req)}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${reconcilingId === req.execution.executionId ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Reconcile via Worker Lookup
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <FilterBar
        searchValue={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          setPage(0);
        }}
        searchPlaceholder="Search pending controlled-file proposals by ID, agent, action, or resource..."
        filters={
          <select
            aria-label="Rows per page"
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(0);
            }}
            className="h-10 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 text-xs font-medium text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
          >
            <option value={10}>10 / page</option>
            <option value={20}>20 / page</option>
            <option value={50}>50 / page</option>
          </select>
        }
      />

      {error ? (
        <ErrorState
          title={`Controlled-file approvals unavailable (${error.code})`}
          message={error.message}
          onRetry={() => void fetchAll()}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pending}
            rowKey={(req) => req.id}
            loading={loading}
            emptyTitle="No pending controlled-file requests"
            emptyDescription="When an authorized agent proposes FILE_READ, FILE_UPDATE, or FILE_DELETE, it appears here for human approval before claim execution."
          />
          {!loading && total > 0 && (
            <Pagination page={page} size={size} total={total} onPageChange={setPage} disabled={loading || submitting} />
          )}
        </>
      )}

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => !submitting && setDecisionTarget(null)}
        title={decisionTarget?.action === 'APPROVE' ? 'Approve Controlled-File Request' : 'Reject Controlled-File Request'}
        description={
          decisionTarget
            ? `${decisionTarget.request.action} on ${decisionTarget.request.resourceId} (rev ${decisionTarget.request.expectedRevision})`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecisionTarget(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="cf-approval-form"
              variant={decisionTarget?.action === 'REJECT' ? 'danger' : 'primary'}
              loading={submitting}
            >
              {decisionTarget?.action === 'APPROVE' ? 'Confirm Approve' : 'Confirm Reject'}
            </Button>
          </>
        }
      >
        {decisionTarget && (
          <form id="cf-approval-form" onSubmit={handleDecisionSubmit} noValidate className="space-y-4">
            <dl className="grid grid-cols-1 gap-2 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Sandbox ID</dt>
                <dd className="font-mono text-[#080808] break-all">{decisionTarget.request.sandboxInstanceId}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Proposal Hash</dt>
                <dd className="font-mono text-[#080808] break-all">{decisionTarget.request.canonicalHash.slice(0, 24)}…</dd>
              </div>
            </dl>
            {commentValidation && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2 text-xs text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{commentValidation}</span>
              </div>
            )}
            {decisionError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2 text-xs text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{decisionError.message}</span>
              </div>
            )}
            <div>
              <label htmlFor="cf-approval-comment" className="block text-xs font-medium text-[#080808]">
                Reviewer Comment (2–500 characters)
              </label>
              <textarea
                id="cf-approval-comment"
                rows={3}
                minLength={2}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-sm text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
                required
              />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={retireModalOpen}
        onClose={() => !submitting && setRetireModalOpen(false)}
        title="Retire Controlled-File Sandbox"
        description="Retiring permanently blocks operations on this sandbox after documenting unresolved outcomes."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRetireModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" form="cf-retire-form" variant="danger" loading={submitting}>
              Confirm Retire Sandbox
            </Button>
          </>
        }
      >
        <form id="cf-retire-form" onSubmit={handleRetireSubmit} noValidate className="space-y-3">
          {retireError && (
            <div role="alert" className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2 text-xs text-[#B91C1C]">
              {retireError}
            </div>
          )}
          <div>
            <label htmlFor="cf-retire-reason" className="block text-xs font-medium text-[#080808]">
              Retirement Reason (2–500 characters)
            </label>
            <textarea
              id="cf-retire-reason"
              rows={3}
              value={retireReason}
              onChange={(e) => setRetireReason(e.target.value)}
              placeholder="Document unresolved outcome or maintenance reason..."
              className="mt-1.5 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-sm text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
              required
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
