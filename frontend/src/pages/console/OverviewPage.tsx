import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { getDashboardStats } from '../../api/dashboard';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { listRequests } from '../../api/requests';
import { RequestDetailDrawer } from '../../components/requests/RequestDetailDrawer';
import { RiskScoreCell } from '../../components/requests/RiskScoreCell';
import { DecisionBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { MetricCard } from '../../components/ui/MetricCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { RiskDistributionBar } from '../../components/ui/RiskDistributionBar';
import { SkeletonCard, SkeletonLine } from '../../components/ui/Skeleton';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import type { DashboardStats, RequestRecord } from '../../types/api';
import { formatUtcTimestamp } from '../../utils/format';

export function OverviewPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<NormalizedApiError | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const [recentRequests, setRecentRequests] = useState<RequestRecord[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState<NormalizedApiError | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<RequestRecord | null>(null);

  const statsSeqRef = useRef(0);
  const recentSeqRef = useRef(0);

  const fetchStats = useCallback(async (signal?: AbortSignal) => {
    const seq = ++statsSeqRef.current;
    setStatsLoading(true);
    setStatsError(null);

    try {
      const data = await getDashboardStats(signal);
      if (seq !== statsSeqRef.current) return;
      setStats(data);
      setLastRefreshedAt(new Date().toISOString());
    } catch (err) {
      if (signal?.aborted) return;
      if (seq !== statsSeqRef.current) return;
      setStatsError(normalizeApiError(err));
    } finally {
      if (!signal?.aborted && seq === statsSeqRef.current) {
        setStatsLoading(false);
      }
    }
  }, []);

  const fetchRecent = useCallback(async (signal?: AbortSignal) => {
    const seq = ++recentSeqRef.current;
    setRecentLoading(true);
    setRecentError(null);

    try {
      const data = await listRequests({ page: 0, size: 5, signal });
      if (seq !== recentSeqRef.current) return;
      setRecentRequests(data.items);
    } catch (err) {
      if (signal?.aborted) return;
      if (seq !== recentSeqRef.current) return;
      setRecentError(normalizeApiError(err));
    } finally {
      if (!signal?.aborted && seq === recentSeqRef.current) {
        setRecentLoading(false);
      }
    }
  }, []);

  const handleRefreshAll = useCallback(() => {
    void fetchStats();
    void fetchRecent();
  }, [fetchStats, fetchRecent]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchStats(controller.signal);
    void fetchRecent(controller.signal);
    return () => controller.abort();
  }, [fetchStats, fetchRecent]);

  const recentColumns: TableColumn<RequestRecord>[] = [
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
        <span className="font-mono text-xs font-semibold text-[#080808]">
          {req.agentCode ?? `${req.agentId.slice(0, 8)}…`}
        </span>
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
      header: 'Risk',
      render: (req) => <RiskScoreCell score={req.riskScore} />,
    },
    {
      key: 'decision',
      header: 'Decision',
      render: (req) => <DecisionBadge decision={req.decision} />,
    },
    {
      key: 'status',
      header: 'Status',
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

  const anyLoading = statsLoading || recentLoading;
  const statsUnavailable = Boolean(statsError) || !stats;

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Security Overview']}
        title="Security Overview"
        description="Server-derived governance metrics, risk distribution, and recent agent action proposals."
        actions={
          <>
            <EnvironmentBadge />
            <Button
              size="sm"
              variant="secondary"
              onClick={handleRefreshAll}
              disabled={anyLoading}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${anyLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </>
        }
      />

      {/* Last refresh timestamp bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#525252]">
        <span className="font-mono">
          Last successful stats refresh:{' '}
          <strong className="font-medium text-[#080808]">
            {lastRefreshedAt ? formatUtcTimestamp(lastRefreshedAt) : 'Not yet loaded'}
          </strong>
        </span>
        <span className="text-[11px]">
          Non-exclusive counters (provisional contract v0.2.1 semantics).
        </span>
      </div>

      {/* Metrics Section */}
      {statsError && (
        <div className="mb-6">
          <ErrorState
            title={`Unable to load dashboard statistics (${statsError.code})`}
            message={statsError.message}
            onRetry={() => void fetchStats()}
          />
        </div>
      )}

      {statsLoading && !stats ? (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard
            label="Total Requests"
            value={statsUnavailable ? null : stats.totalRequests}
            unavailable={statsUnavailable}
            caption="All persisted proposals"
            indicatorColor="neutral"
            icon={<Activity className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="Allowed Decisions"
            value={statsUnavailable ? null : stats.allowed}
            unavailable={statsUnavailable}
            caption="Original ALLOW decisions"
            indicatorColor="allow"
            icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="Blocked Decisions"
            value={statsUnavailable ? null : stats.blocked}
            unavailable={statsUnavailable}
            caption="Original BLOCK decisions"
            indicatorColor="block"
            icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="Pending Approvals"
            value={statsUnavailable ? null : stats.pending}
            unavailable={statsUnavailable}
            caption="Current PENDING states"
            indicatorColor="approval"
            icon={<Clock className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="Executed Requests"
            value={statsUnavailable ? null : stats.executed}
            unavailable={statsUnavailable}
            caption="Current EXECUTED states"
            indicatorColor="allow"
            icon={<PlayCircle className="h-4 w-4" aria-hidden="true" />}
          />
        </div>
      )}

      {/* Risk Distribution Card */}
      <Card className="mb-6">
        <CardHeader
          title="Evaluated Risk Distribution"
          subtitle="Grouped into Low (0–29), Medium (30–69), and High (70–100) from GET /api/dashboard/stats."
        />
        <div className="p-4 sm:p-5">
          {statsLoading && !stats ? (
            <div className="space-y-3">
              <SkeletonLine className="h-3 w-full" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SkeletonLine className="h-16 w-full" />
                <SkeletonLine className="h-16 w-full" />
                <SkeletonLine className="h-16 w-full" />
              </div>
            </div>
          ) : statsUnavailable ? (
            <RiskDistributionBar low={0} medium={0} high={0} unavailable />
          ) : (
            <>
              <RiskDistributionBar
                low={stats.riskDistribution.low}
                medium={stats.riskDistribution.medium}
                high={stats.riskDistribution.high}
              />
              {stats.riskDistribution.low +
                stats.riskDistribution.medium +
                stats.riskDistribution.high ===
                0 && (
                <p className="mt-3 text-xs text-[#525252]">
                  No evaluated risk scores have been recorded yet. Proposals denied before risk
                  scoring carry a null score and are omitted from risk bands.
                </p>
              )}
            </>
          )}
        </div>
      </Card>

      {/* Recent Governed Requests */}
      <Card>
        <CardHeader
          title="Recent Governed Requests"
          subtitle="Latest 5 action proposals returned by GET /api/requests."
          action={
            <Link
              to="/app/requests"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#080808] underline decoration-[#D9D9D6] underline-offset-4 hover:decoration-[#080808]"
            >
              View all requests
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />
        <div className="p-4 sm:p-5">
          {recentError ? (
            <ErrorState
              title={`Unable to load recent requests (${recentError.code})`}
              message={recentError.message}
              onRetry={() => void fetchRecent()}
            />
          ) : (
            <DataTable
              columns={recentColumns}
              rows={recentRequests}
              rowKey={(req) => req.id}
              loading={recentLoading}
              emptyTitle="No governed requests recorded yet"
              emptyDescription="Recent proposals submitted by AI agents will appear here once recorded by the backend."
            />
          )}
        </div>
      </Card>

      <RequestDetailDrawer
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        sourcePathLabel="GET /api/requests"
      />
    </DashboardLayout>
  );
}
