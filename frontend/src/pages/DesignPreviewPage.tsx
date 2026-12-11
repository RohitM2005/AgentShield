import { useState } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BadgePreviewRow } from './previewHelpers';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type TableColumn } from '../components/ui/DataTable';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { FilterBar } from '../components/ui/FilterBar';
import { JsonViewer } from '../components/ui/JsonViewer';
import { LifecycleStepper } from '../components/ui/LifecycleStepper';
import { MetricCard } from '../components/ui/MetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { RiskDistributionBar } from '../components/ui/RiskDistributionBar';
import { SkeletonCard } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { DashboardLayout } from '../layouts/DashboardLayout';
import type { UserRole } from '../types/api';

interface SpecRow {
  action: string;
  resource: string;
  effect: string;
}

const SPEC_ROWS: SpecRow[] = [
  { action: 'READ_CUSTOMERS', resource: 'customers-db', effect: 'SANDBOX_DB_READ' },
  { action: 'SEND_BULK_EMAIL', resource: 'bulk-mailer', effect: 'SANDBOX_OUTBOX_SEND' },
  { action: 'CHANGE_SECURITY_SETTING', resource: 'security-config', effect: 'SANDBOX_CONFIG_UPDATE' },
];

export function DesignPreviewPage() {
  const [previewRole, setPreviewRole] = useState<UserRole>('ADMIN');
  const [search, setSearch] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { pushToast } = useToast();

  const filtered = SPEC_ROWS.filter(
    (r) =>
      r.action.toLowerCase().includes(search.toLowerCase()) ||
      r.resource.toLowerCase().includes(search.toLowerCase()),
  );

  const columns: TableColumn<SpecRow>[] = [
    { key: 'action', header: 'Action Spec', render: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: 'resource', header: 'Canonical Resource', render: (r) => <span className="font-mono text-xs">{r.resource}</span> },
    { key: 'effect', header: 'Sandbox Effect', render: (r) => <span className="font-mono text-xs">{r.effect}</span> },
  ];

  return (
    <DashboardLayout isPreview previewRole={previewRole}>
      <div
        role="status"
        className="mb-6 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#EAB308]/50 bg-[#EAB308]/12 p-4 text-xs text-[#854D0E] sm:flex-row sm:items-center"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            <strong>DEVELOPMENT UI SHELL PREVIEW:</strong> Unauthenticated visual preview of
            reusable components only. Protected routes (<code className="font-mono">/app/*</code>)
            still require authentication. Zero operational data fabricated.
          </span>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          <Button
            size="sm"
            variant={previewRole === 'ADMIN' ? 'primary' : 'secondary'}
            onClick={() => setPreviewRole('ADMIN')}
          >
            Preview ADMIN nav
          </Button>
          <Button
            size="sm"
            variant={previewRole === 'APPROVER' ? 'primary' : 'secondary'}
            onClick={() => setPreviewRole('APPROVER')}
          >
            Preview APPROVER nav
          </Button>
        </div>
      </div>

      <PageHeader
        breadcrumbs={['Development Preview', 'Hybrid Monochrome Shell']}
        title="Console Component & Layout Shell"
        description="Structural verification of Phase 01 reusable UI primitives under the Hybrid Contrast Console theme."
        actions={
          <>
            <Link
              to="/app/overview"
              className="inline-flex min-h-[38px] items-center rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] px-3 text-xs font-medium text-[#080808] hover:border-[#080808]"
            >
              Test Protected Route Redirect
            </Link>
            <Link
              to="/"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#080808] px-3.5 text-xs font-medium text-[#FFFFFF]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Landing Page
            </Link>
          </>
        }
      />

      {/* Explicit unavailable metric states */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total Requests"
          unavailable
          caption="Awaiting Phase 02 API"
          indicatorColor="neutral"
        />
        <MetricCard
          label="Allowed"
          unavailable
          caption="Awaiting Phase 02 API"
          indicatorColor="allow"
        />
        <MetricCard
          label="Pending Approval"
          unavailable
          caption="Awaiting Phase 02 API"
          indicatorColor="approval"
        />
        <MetricCard
          label="Blocked"
          unavailable
          caption="Awaiting Phase 02 API"
          indicatorColor="block"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Semantic Badges & Lifecycle Stepper" subtitle="Color paired strictly with text" />
          <div className="space-y-4 p-4 sm:p-5">
            <BadgePreviewRow />
            <div className="border-t border-[#D9D9D6] pt-4">
              <p className="mb-2 font-mono text-[11px] uppercase text-[#525252]">Lifecycle Stepper</p>
              <LifecycleStepper decision="HUMAN_APPROVAL" status="PENDING" />
            </div>
            <div className="flex flex-wrap gap-2 border-t border-[#D9D9D6] pt-4">
              <Button size="sm" onClick={() => setConfirmOpen(true)}>
                Open Confirm Dialog
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  pushToast({
                    tone: 'success',
                    title: 'Toast Notification Ready',
                    message: 'Phase 01 toast component verified.',
                  })
                }
              >
                Trigger Toast
              </Button>
            </div>
          </div>
        </Card>

        <Card className="min-w-0">
          <CardHeader title="Risk Distribution & Skeleton States" subtitle="Zero fabricated counts" />
          <div className="space-y-5 p-4 sm:p-5">
            <RiskDistributionBar low={0} medium={0} high={0} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Filter canonical action specs..."
          />
          <DataTable
            columns={columns}
            rows={filtered}
            rowKey={(r) => r.action}
            emptyTitle="No matching action specs"
            emptyDescription="Clear the search filter to view the canonical action specifications."
          />
        </div>
        <div className="min-w-0 lg:col-span-5">
          <JsonViewer
            title="Carbon #171717 JSON Viewer"
            data={{
              contractVersion: '0.2.1',
              phase: '01.1-responsive-refinement',
              authState: 'unauthenticated-preview',
              longTokenExample: 'SANDBOX_OUTBOX_SEND_VERIFICATION_CHECK',
            }}
          />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <EmptyState
          title="Reusable Empty State"
          description="Displayed when a filtered table or queue contains zero records."
        />
        <ErrorState
          title="Reusable Error State"
          message="Displayed cleanly when an API call returns 401/403/500 or fails to reach the gateway."
          onRetry={() =>
            pushToast({
              tone: 'neutral',
              title: 'Retry action triggered',
              message: 'Live/mock retry handlers connect in Phase 02.',
            })
          }
        />
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          pushToast({
            tone: 'neutral',
            title: 'Dialog confirmed',
            message: 'Approval decision confirmation modal verified.',
          });
        }}
        title="Confirm Governance Action"
        description="Reusable confirmation dialog for high-impact actions such as approving or rejecting pending requests."
        confirmLabel="Acknowledge"
      />
    </DashboardLayout>
  );
}
