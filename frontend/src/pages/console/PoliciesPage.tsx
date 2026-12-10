import { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { listPolicies } from '../../api/policies';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { DecisionBadge, PolicyEffectBadge, SensitivityBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import { CANONICAL_ACTION_CATALOG, type Policy } from '../../types/api';

const ACTION_RESOURCE_MAP = new Map(
  CANONICAL_ACTION_CATALOG.map((item) => [item.action, item.resource]),
);

export function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);

  const requestSeqRef = useRef(0);

  const fetchPolicies = useCallback(async (signal?: AbortSignal) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const data = await listPolicies(signal);
      if (seq !== requestSeqRef.current) return;
      setPolicies(data.items);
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
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPolicies(controller.signal);
    return () => controller.abort();
  }, [fetchPolicies]);

  const columns: TableColumn<Policy>[] = [
    {
      key: 'name',
      header: 'Policy Name',
      render: (policy) => (
        <div className="min-w-0">
          <p className="font-medium text-[#080808]">{policy.name}</p>
          <p className="font-mono text-[11px] text-[#525252]">{policy.id}</p>
        </div>
      ),
    },
    {
      key: 'actionType',
      header: 'Action & Canonical Resource',
      render: (policy) => (
        <div>
          <p className="font-mono text-xs font-medium text-[#080808]">{policy.actionType}</p>
          <p className="font-mono text-[11px] text-[#525252]">
            {ACTION_RESOURCE_MAP.get(policy.actionType) ?? 'Server-mapped'}
          </p>
        </div>
      ),
    },
    {
      key: 'minSensitivity',
      header: 'Min Sensitivity',
      render: (policy) => <SensitivityBadge sensitivity={policy.minSensitivity} />,
    },
    {
      key: 'effect',
      header: 'Governance Effect',
      render: (policy) => <PolicyEffectBadge effect={policy.effect} />,
    },
    {
      key: 'enabled',
      header: 'Policy Status',
      render: (policy) => (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
            policy.enabled
              ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]'
              : 'border-[#D9D9D6] bg-[#F2F2EF] text-[#525252]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${policy.enabled ? 'bg-[#22C55E]' : 'bg-[#737373]'}`}
            aria-hidden="true"
          />
          {policy.enabled ? 'ENABLED' : 'DISABLED'}
        </span>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Policies (Read-Only)']}
        title="Security Policies (Read-Only)"
        description="Inspect active seeded governance policies evaluated by the backend decision engine."
        actions={
          <>
            <EnvironmentBadge />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void fetchPolicies()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      <div
        role="status"
        className="mb-6 flex items-start gap-2.5 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] px-4 py-3 text-xs text-[#525252]"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#080808]" aria-hidden="true" />
        <p className="min-w-0 leading-relaxed">
          <strong className="text-[#080808]">Read-only MVP policy view:</strong> Policy creation,
          editing, deletion, and toggling are deferred until after the MVP review. All records below
          come directly from <code className="font-mono">GET /api/policies</code> ({total} total).
        </p>
      </div>

      {error ? (
        <ErrorState
          title={`Unable to load security policies (${error.code})`}
          message={error.message}
          onRetry={() => void fetchPolicies()}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={policies}
          rowKey={(policy) => policy.id}
          loading={loading}
          emptyTitle="No seeded policies returned"
          emptyDescription="The server returned zero policy records from GET /api/policies."
        />
      )}

      {/* Clearly labeled canonical fixture reference */}
      <Card className="mt-6">
        <CardHeader
          title="Canonical Action & Resource Reference (Expected MVP Demo Baseline)"
          subtitle="Informational mapping from OpenAPI v0.2.1 & demo-provisioning.md — authoritative decisions run server-side."
        />
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 sm:p-5">
          {CANONICAL_ACTION_CATALOG.map((item) => (
            <div
              key={item.action}
              className="flex min-w-0 flex-col justify-between rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold text-[#080808] break-all">{item.action}</span>
                <DecisionBadge decision={item.expectedDecision} />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#525252]">
                <span>{item.resource}</span>
                <span className="tabular-nums">Base score: {item.demoScore}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </DashboardLayout>
  );
}
