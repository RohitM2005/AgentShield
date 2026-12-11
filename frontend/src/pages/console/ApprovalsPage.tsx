import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  Clock,
  Eye,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useViewLifetime } from '../../auth/useViewLifetime';
import { listPendingRequests, submitApprovalDecision } from '../../api/approvals';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { RequestDetailDrawer } from '../../components/requests/RequestDetailDrawer';
import { RiskScoreCell } from '../../components/requests/RiskScoreCell';
import { DecisionBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { MetricCard } from '../../components/ui/MetricCard';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { useToast } from '../../components/ui/Toast';
import { ControlledFileApprovalsPanel } from '../../components/approvals/ControlledFileApprovalsPanel';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import type { ApprovalAction, RequestRecord } from '../../types/api';
import { formatUtcTimestamp, getRemainingDeadlineInfo } from '../../utils/format';
import { useDebouncedValue } from '../../utils/useDebouncedValue';

interface DecisionTarget {
  request: RequestRecord;
  action: ApprovalAction;
}

export function ApprovalsPage() {
  const { pushToast } = useToast();
  const location = useLocation();
  const captureView = useViewLifetime();
  const [queueTab, setQueueTab] = useState<'canonical' | 'controlled-files'>('canonical');

  const [pendingRequests, setPendingRequests] = useState<RequestRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<RequestRecord | null>(null);

  // Decision modal state
  const [decisionTarget, setDecisionTarget] = useState<DecisionTarget | null>(null);
  const [comment, setComment] = useState('');
  const [commentValidation, setCommentValidation] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<NormalizedApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [staleDecisionBlocked, setStaleDecisionBlocked] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestSeqRef = useRef(0);
  const autoRefreshedExpiredRef = useRef<Set<string>>(new Set());

  const clearReviewState = useCallback(() => {
    setSelectedRequest(null);
    setDecisionTarget(null);
    setComment('');
    setCommentValidation(null);
    setDecisionError(null);
    setStaleDecisionBlocked(false);
  }, []);

  // Wipe transient review/comment state on route change or unmount.
  useEffect(() => {
    return () => {
      clearReviewState();
    };
  }, [location.pathname, clearReviewState]);

  const fetchPending = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const data = await listPendingRequests({
          page,
          size,
          search: debouncedSearch,
          signal,
        });
        if (seq !== requestSeqRef.current) return;
        setPendingRequests(data.items);
        setTotal(data.total);
        setNowMs(Date.now());
      } catch (err) {
        if (signal?.aborted) return;
        if (seq !== requestSeqRef.current) return;
        setError(normalizeApiError(err));
      } finally {
        if (!signal?.aborted && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [page, size, debouncedSearch],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchPending(controller.signal);
    return () => controller.abort();
  }, [fetchPending]);

  // Informational 1s tick only while there are pending rows with deadlines.
  useEffect(() => {
    const hasDeadlines = pendingRequests.some((req) => Boolean(req.expiresAt));
    if (!hasDeadlines) return;

    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [pendingRequests]);

  // Trigger a single authoritative refresh when a displayed deadline passes client-side.
  useEffect(() => {
    if (loading || pendingRequests.length === 0) return;

    const newlyExpired = pendingRequests.find((req) => {
      if (!req.expiresAt) return false;
      const info = getRemainingDeadlineInfo(req.expiresAt, nowMs);
      return info.isExpired && !autoRefreshedExpiredRef.current.has(req.id);
    });

    if (newlyExpired) {
      autoRefreshedExpiredRef.current.add(newlyExpired.id);
      void fetchPending();
    }
  }, [pendingRequests, nowMs, loading, fetchPending]);

  function openDecisionModal(request: RequestRecord, action: ApprovalAction) {
    setDecisionTarget({ request, action });
    setComment('');
    setCommentValidation(null);
    setDecisionError(null);
    setStaleDecisionBlocked(false);
  }

  function closeDecisionModal() {
    if (submitting) return;
    setDecisionTarget(null);
    setComment('');
    setCommentValidation(null);
    setDecisionError(null);
    setStaleDecisionBlocked(false);
  }

  async function handleSubmitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decisionTarget || submitting || staleDecisionBlocked) return;
    const view = captureView();

    const { request, action } = decisionTarget;
    const deadlineInfo = getRemainingDeadlineInfo(request.expiresAt, Date.now());
    if (deadlineInfo.isExpired) {
      setStaleDecisionBlocked(true);
      setCommentValidation('Displayed approval deadline has passed. Refreshing queue from server.');
      void fetchPending();
      return;
    }

    if (comment.length < 2 || comment.length > 500) {
      setCommentValidation('Reviewer comment is required and must be 2 to 500 characters.');
      return;
    }

    setCommentValidation(null);
    setDecisionError(null);
    setSubmitting(true);

    try {
      const updated = await submitApprovalDecision(request, {
        decision: action,
        comment,
      }, view.signal);
      if (!view.isCurrent()) return;

      setDecisionTarget(null);
      setComment('');
      setDecisionError(null);
      setStaleDecisionBlocked(false);
      if (selectedRequest?.id === updated.id) {
        setSelectedRequest(null);
      }

      if (action === 'APPROVE') {
        pushToast({
          tone: 'success',
          title: `Request approved (${updated.status})`,
          message:
            'Authorized for potential later owning-agent execution; the action has not executed yet.',
        });
      } else {
        pushToast({
          tone: 'neutral',
          title: `Request rejected (${updated.status})`,
          message: 'The gateway will refuse execution for this request.',
        });
      }

      void fetchPending(view.signal);
    } catch (err) {
      if (!view.isCurrent()) return;
      const normalized = normalizeApiError(err);
      setDecisionError(normalized.kind === 'server' || normalized.isNetworkError ? {
        ...normalized, message: 'The decision could not be verified. Refresh and reconcile the request before acting again.',
      } : normalized);

      if (
        normalized.status === 404 ||
        normalized.status === 409 ||
        normalized.status === 410 ||
        normalized.isNetworkError || normalized.kind === 'server'
      ) {
        setStaleDecisionBlocked(true);
        setSelectedRequest(null);
        void fetchPending(view.signal);
      }
    } finally {
      if (view.isCurrent()) setSubmitting(false);
    }
  }

  const columns: TableColumn<RequestRecord>[] = [
    {
      key: 'id',
      header: 'Request ID',
      render: (req) => (
        <button
          type="button"
          onClick={() => setSelectedRequest(req)}
          className="font-mono text-xs font-medium text-[#080808] underline decoration-[#D9D9D6] underline-offset-4 hover:decoration-[#080808]"
          title={req.id}
        >
          {req.id.slice(0, 8)}…
        </button>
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
      key: 'action',
      header: 'Action & Resource',
      render: (req) => (
        <div>
          <p className="font-mono text-xs font-medium text-[#080808]">{req.action}</p>
          <p className="font-mono text-[11px] text-[#525252]">{req.resource}</p>
        </div>
      ),
    },
    {
      key: 'riskScore',
      header: 'Risk Score',
      render: (req) => <RiskScoreCell score={req.riskScore} />,
    },
    {
      key: 'decision',
      header: 'Decision & Status',
      render: (req) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <DecisionBadge decision={req.decision} />
          <StatusBadge status={req.status} />
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Created (UTC)',
      render: (req) => (
        <span className="font-mono text-[11px] text-[#525252] tabular-nums">
          {formatUtcTimestamp(req.createdAt)}
        </span>
      ),
    },
    {
      key: 'expiresAt',
      header: 'Approval Deadline',
      render: (req) => {
        const deadline = getRemainingDeadlineInfo(req.expiresAt, nowMs);
        return (
          <div className="space-y-0.5">
            <p className="font-mono text-[11px] text-[#080808] tabular-nums">
              {formatUtcTimestamp(req.expiresAt)}
            </p>
            <p
              className={`inline-flex items-center gap-1 font-mono text-[10px] ${
                deadline.isExpired ? 'text-[#B91C1C]' : 'text-[#854D0E]'
              }`}
            >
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
            <Button size="sm" variant="secondary" onClick={() => setSelectedRequest(req)}>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={disabled}
              onClick={() => openDecisionModal(req, 'APPROVE')}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Approve
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={disabled}
              onClick={() => openDecisionModal(req, 'REJECT')}
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  const selectedDeadline = selectedRequest
    ? getRemainingDeadlineInfo(selectedRequest.expiresAt, nowMs)
    : null;
  const targetDeadline = decisionTarget
    ? getRemainingDeadlineInfo(decisionTarget.request.expiresAt, nowMs)
    : null;

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Approval Center']}
        title="Approval Center"
        description="Inspect pending high-risk agent proposals and submit APPROVE or REJECT decisions before deadline expiry."
        actions={
          <>
            <EnvironmentBadge />
            {queueTab === 'canonical' && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void fetchPending()}
                disabled={loading || submitting}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </Button>
            )}
          </>
        }
      />

      <div className="mb-6 flex flex-wrap gap-2 border-b border-[#D9D9D6] pb-3" role="tablist" aria-label="Approval queues">
        <button
          type="button"
          role="tab"
          aria-selected={queueTab === 'canonical'}
          onClick={() => setQueueTab('canonical')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            queueTab === 'canonical'
              ? 'bg-[#080808] text-[#FFFFFF]'
              : 'border border-[#D9D9D6] bg-[#FFFFFF] text-[#303030] hover:bg-[#F2F2EF]'
          }`}
        >
          Canonical Action Approvals
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={queueTab === 'controlled-files'}
          onClick={() => setQueueTab('controlled-files')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            queueTab === 'controlled-files'
              ? 'bg-[#080808] text-[#FFFFFF]'
              : 'border border-[#D9D9D6] bg-[#FFFFFF] text-[#303030] hover:bg-[#F2F2EF]'
          }`}
        >
          Controlled File Approvals
        </button>
      </div>

      {queueTab === 'controlled-files' ? (
        <ControlledFileApprovalsPanel />
      ) : (
        <>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label="Pending Approvals"
          value={error ? null : loading ? '…' : total}
          unavailable={Boolean(error)}
          caption="Server-filtered PENDING queue (GET /api/requests/pending)"
          indicatorColor="approval"
          icon={<CheckSquare className="h-4 w-4" aria-hidden="true" />}
        />
        <div className="sm:col-span-1 lg:col-span-2 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4 sm:p-5 text-xs text-[#525252] flex items-center">
          <p className="leading-relaxed">
            <strong className="text-[#080808]">Governance Guarantee:</strong> Approving a request
            records status <code className="font-mono text-[#080808]">APPROVED</code> for a single
            immutable request ID and hash. It authorizes potential later execution by the owning
            Python agent—it never executes actions from the browser.
          </p>
        </div>
      </div>

      <FilterBar
        searchValue={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          setPage(0);
        }}
        searchPlaceholder="Search pending requests by ID, agent code, action, or resource..."
        filters={
          <>
            <label className="sr-only" htmlFor="pending-page-size">
              Rows per page
            </label>
            <select
              id="pending-page-size"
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
          </>
        }
      />

      {error ? (
        <ErrorState
          title={`Unable to load pending approvals (${error.code})`}
          message={error.message}
          onRetry={() => void fetchPending()}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pendingRequests}
            rowKey={(req) => req.id}
            loading={loading}
            emptyTitle="No pending approval requests"
            emptyDescription="When an AI agent proposes an action requiring HUMAN_APPROVAL, it will appear in this queue until approved, rejected, or expired."
          />
          {!loading && total > 0 && (
            <Pagination
              page={page}
              size={size}
              total={total}
              onPageChange={setPage}
              disabled={loading || submitting}
            />
          )}
        </>
      )}

      {/* Request Inspection Drawer */}
      <RequestDetailDrawer
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        sourcePathLabel="GET /api/requests/pending"
        deadlineBadge={
          selectedDeadline?.hasDeadline ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                selectedDeadline.isExpired
                  ? 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]'
                  : 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]'
              }`}
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              {selectedDeadline.label}
            </span>
          ) : null
        }
        footer={
          selectedRequest ? (
            <>
              <Button variant="secondary" onClick={() => setSelectedRequest(null)}>
                Close
              </Button>
              <Button
                variant="danger"
                disabled={
                  submitting ||
                  Boolean(selectedDeadline?.isExpired) ||
                  selectedRequest.status !== 'PENDING'
                }
                onClick={() => openDecisionModal(selectedRequest, 'REJECT')}
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Reject Request
              </Button>
              <Button
                variant="primary"
                disabled={
                  submitting ||
                  Boolean(selectedDeadline?.isExpired) ||
                  selectedRequest.status !== 'PENDING'
                }
                onClick={() => openDecisionModal(selectedRequest, 'APPROVE')}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Approve Request
              </Button>
            </>
          ) : undefined
        }
      />

      {/* Approve / Reject Confirmation Modal */}
      <Modal
        open={Boolean(decisionTarget)}
        onClose={closeDecisionModal}
        title={
          decisionTarget?.action === 'APPROVE'
            ? 'Confirm Request Approval'
            : 'Confirm Request Rejection'
        }
        description={
          decisionTarget
            ? `${decisionTarget.request.action} on ${decisionTarget.request.resource}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeDecisionModal} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="approval-decision-form"
              variant={decisionTarget?.action === 'REJECT' ? 'danger' : 'primary'}
              loading={submitting}
              disabled={staleDecisionBlocked || Boolean(targetDeadline?.isExpired)}
            >
              {submitting
                ? 'Submitting Decision...'
                : decisionTarget?.action === 'APPROVE'
                  ? 'Confirm Approve'
                  : 'Confirm Reject'}
            </Button>
          </>
        }
      >
        {decisionTarget && (
          <form
            id="approval-decision-form"
            onSubmit={handleSubmitDecision}
            noValidate
            className="space-y-4"
          >
            <dl className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Request UUID</dt>
                <dd className="mt-0.5 font-mono text-[#080808] break-all">
                  {decisionTarget.request.id}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Action &amp; Resource</dt>
                <dd className="mt-0.5 font-mono font-semibold text-[#080808] break-all">
                  {decisionTarget.request.action} · {decisionTarget.request.resource}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Selected Decision</dt>
                <dd className="mt-1">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                      decisionTarget.action === 'APPROVE'
                        ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]'
                        : 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]'
                    }`}
                  >
                    {decisionTarget.action}
                  </span>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Risk Assessment</dt>
                <dd className="mt-1">
                  <RiskScoreCell score={decisionTarget.request.riskScore} showFullBand />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Approval Deadline</dt>
                <dd className="mt-0.5 font-mono text-[#080808]">
                  {formatUtcTimestamp(decisionTarget.request.expiresAt)}
                  {targetDeadline?.hasDeadline && (
                    <span className="block text-[10px] text-[#525252]">{targetDeadline.label}</span>
                  )}
                </dd>
              </div>
            </dl>

            <p className="rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] p-3 text-xs leading-relaxed text-[#525252] break-words">
              {decisionTarget.action === 'APPROVE'
                ? 'Approving sets lifecycle status to APPROVED so the owning agent may request sandbox execution before expiry. Approval does not execute the action immediately.'
                : 'Rejecting sets lifecycle status to REJECTED. Any subsequent execution attempt will be refused by the gateway.'}
            </p>

            {commentValidation && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2.5 text-xs font-medium text-[#B91C1C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{commentValidation}</span>
              </div>
            )}

            {decisionError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2.5 text-xs text-[#B91C1C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">
                    {decisionError.status === 409
                      ? 'Decision Conflict (HTTP 409)'
                      : decisionError.status === 410
                        ? 'Approval Expired (HTTP 410)'
                        : decisionError.status === 404
                          ? 'Request Unavailable (HTTP 404)'
                          : decisionError.isNetworkError
                            ? 'Uncertain Outcome — Server Unreachable'
                            : `Decision Failed (${decisionError.code})`}
                  </p>
                  <p className="break-words">{decisionError.message}</p>
                  {staleDecisionBlocked && (
                    <p className="font-medium">
                      The pending queue has been refreshed. Close this dialog and inspect the updated
                      queue before taking further action.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="approval-comment" className="block text-xs font-medium text-[#080808]">
                  Reviewer Comment (Required)
                </label>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    comment.length > 500 || (comment.length > 0 && comment.length < 2)
                      ? 'text-[#B91C1C]'
                      : 'text-[#525252]'
                  }`}
                >
                  {comment.length} / 500
                </span>
              </div>
              <textarea
                id="approval-comment"
                rows={3}
                minLength={2}
                maxLength={500}
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  if (commentValidation) setCommentValidation(null);
                }}
                disabled={submitting || staleDecisionBlocked}
                placeholder={
                  decisionTarget.action === 'APPROVE'
                    ? 'Explain why this request is safe to authorize (2–500 characters)...'
                    : 'Explain why this request is rejected (2–500 characters)...'
                }
                className="mt-1.5 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-sm text-[#080808] placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-60"
                required
                autoFocus
              />
            </div>
          </form>
        )}
      </Modal>
        </>
      )}
    </DashboardLayout>
  );
}
