import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, RefreshCw } from 'lucide-react';
import { listRequests } from '../../api/requests';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { RequestDetailDrawer } from '../../components/requests/RequestDetailDrawer';
import { RiskScoreCell } from '../../components/requests/RiskScoreCell';
import { DecisionBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import type { Decision, RequestRecord, RequestStatus } from '../../types/api';
import { formatUtcTimestamp } from '../../utils/format';
import { useDebouncedValue } from '../../utils/useDebouncedValue';

const ALL_STATUSES: RequestStatus[] = [
  'BLOCKED',
  'ALLOWED',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'EXECUTING',
  'EXECUTED',
  'FAILED',
];

const ALL_DECISIONS: Decision[] = ['ALLOW', 'BLOCK', 'HUMAN_APPROVAL'];

export function RequestsPage() {
  const [requests, setRequests] = useState<RequestRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState<RequestStatus | ''>('');
  const [decisionFilter, setDecisionFilter] = useState<Decision | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<RequestRecord | null>(null);

  const requestSeqRef = useRef(0);

  const fetchRequests = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const data = await listRequests({
          page,
          size,
          status: statusFilter,
          decision: decisionFilter,
          search: debouncedSearch,
          signal,
        });
        if (seq !== requestSeqRef.current) return;
        setRequests(data.items);
        setTotal(data.total);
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
    [page, size, statusFilter, decisionFilter, debouncedSearch],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal);
    return () => controller.abort();
  }, [fetchRequests]);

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
      header: 'Decision',
      render: (req) => <DecisionBadge decision={req.decision} />,
    },
    {
      key: 'status',
      header: 'Lifecycle Status',
      render: (req) => <StatusBadge status={req.status} />,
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
      render: (req) => (
        <span className="font-mono text-[11px] text-[#525252] tabular-nums">
          {formatUtcTimestamp(req.expiresAt)}
        </span>
      ),
    },
    {
      key: 'inspect',
      header: 'Details',
      align: 'right',
      render: (req) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedRequest(req)}>
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Action Requests']}
        title="Action Requests"
        description="Monitor governance proposals, server-derived risk evaluations, and request lifecycle states."
        actions={
          <>
            <EnvironmentBadge />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void fetchRequests()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      <FilterBar
        searchValue={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          setPage(0);
        }}
        searchPlaceholder="Search by request ID, agent code, action, or resource..."
        filters={
          <>
            <label className="sr-only" htmlFor="request-decision-filter">
              Filter by decision
            </label>
            <select
              id="request-decision-filter"
              value={decisionFilter}
              onChange={(e) => {
                setDecisionFilter(e.target.value as Decision | '');
                setPage(0);
              }}
              className="h-10 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 text-xs font-medium text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="">All Decisions</option>
              {ALL_DECISIONS.map((dec) => (
                <option key={dec} value={dec}>
                  {dec}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="request-status-filter">
              Filter by lifecycle status
            </label>
            <select
              id="request-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as RequestStatus | '');
                setPage(0);
              }}
              className="h-10 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 text-xs font-medium text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="">All Statuses (9)</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="request-page-size">
              Rows per page
            </label>
            <select
              id="request-page-size"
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
          title={`Unable to load action requests (${error.code})`}
          message={error.message}
          onRetry={() => void fetchRequests()}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={requests}
            rowKey={(req) => req.id}
            loading={loading}
            emptyTitle="No action requests found"
            emptyDescription="No requests matched the current search or decision/status filters."
          />
          {!loading && total > 0 && (
            <Pagination
              page={page}
              size={size}
              total={total}
              onPageChange={setPage}
              disabled={loading}
            />
          )}
        </>
      )}

      <RequestDetailDrawer
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        sourcePathLabel="GET /api/requests"
      />
    </DashboardLayout>
  );
}
