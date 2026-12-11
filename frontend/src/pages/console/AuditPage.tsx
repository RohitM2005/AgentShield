import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Eye, FilterX, Lock, RefreshCw, X } from 'lucide-react';
import { listAuditEvents, UUID_V4_PATTERN } from '../../api/audit';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { Button } from '../../components/ui/Button';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { JsonViewer } from '../../components/ui/JsonViewer';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import type { AuditEvent } from '../../types/api';
import { formatUtcTimestamp } from '../../utils/format';
import { useDebouncedValue } from '../../utils/useDebouncedValue';
import { useDialogFocus } from '../../components/ui/useDialogFocus';

const COMMON_EVENT_TYPES = [
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILURE',
  'AGENT_REGISTERED',
  'AGENT_STATUS_CHANGED',
  'REQUEST_SUBMITTED',
  'REQUEST_ALLOWED',
  'REQUEST_BLOCKED',
  'REQUEST_PENDING_APPROVAL',
  'APPROVAL_GRANTED',
  'APPROVAL_REJECTED',
  'APPROVAL_EXPIRED',
  'REQUEST_EXECUTED',
  'REQUEST_FAILED',
];

export function AuditPage() {
  const [query] = useSearchParams();
  const linkedRequest = query.get('requestId') ?? '';
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);

  const [searchInput, setSearchInput] = useState('');
  const [requestIdInput, setRequestIdInput] = useState(() => UUID_V4_PATTERN.test(linkedRequest) ? linkedRequest : '');
  const [eventTypeInput, setEventTypeInput] = useState('');

  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const debouncedRequestId = useDebouncedValue(requestIdInput, 300);
  const debouncedEventType = useDebouncedValue(eventTypeInput, 300);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const drawerId = useId();
  const overlay = useDialogFocus(Boolean(selectedEvent), () => setSelectedEvent(null));

  const requestSeqRef = useRef(0);

  const trimmedRequestId = debouncedRequestId.trim();
  const isRequestIdInvalid =
    trimmedRequestId.length > 0 && !UUID_V4_PATTERN.test(trimmedRequestId);

  const fetchAudit = useCallback(
    async (signal?: AbortSignal) => {
      if (isRequestIdInvalid) {
        setLoading(false);
        return;
      }

      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const data = await listAuditEvents({
          page,
          size,
          requestId: trimmedRequestId || undefined,
          eventType: debouncedEventType.trim() || undefined,
          search: debouncedSearch,
          signal,
        });
        if (seq !== requestSeqRef.current) return;
        setEvents(data.items);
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
    [page, size, trimmedRequestId, debouncedEventType, debouncedSearch, isRequestIdInvalid],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchAudit(controller.signal);
    return () => controller.abort();
  }, [fetchAudit]);

  const hasActiveFilters = Boolean(
    searchInput.trim() || requestIdInput.trim() || eventTypeInput.trim(),
  );

  function handleClearFilters() {
    setSearchInput('');
    setRequestIdInput('');
    setEventTypeInput('');
    setPage(0);
    setError(null);
  }

  const columns: TableColumn<AuditEvent>[] = [
    {
      key: 'id',
      header: 'Event ID',
      render: (evt) => (
        <button
          type="button"
          onClick={() => setSelectedEvent(evt)}
          className="font-mono text-xs font-medium text-[#080808] underline decoration-[#D9D9D6] underline-offset-4 hover:decoration-[#080808]"
          title={evt.id}
        >
          {evt.id.slice(0, 8)}…
        </button>
      ),
    },
    {
      key: 'eventType',
      header: 'Event Type',
      render: (evt) => (
        <span className="inline-flex items-center rounded-md border border-[#D9D9D6] bg-[#F2F2EF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#080808]">
          {evt.eventType || 'UNKNOWN'}
        </span>
      ),
    },
    {
      key: 'requestId',
      header: 'Request ID',
      render: (evt) => (
        <span className="font-mono text-xs text-[#525252]" title={evt.requestId ?? undefined}>
          {evt.requestId ? `${evt.requestId.slice(0, 8)}…` : '—'}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (evt) => (
        <span className="font-mono text-xs text-[#080808]">{evt.actor || '—'}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Timestamp (UTC)',
      render: (evt) => (
        <span className="font-mono text-[11px] text-[#525252] tabular-nums">
          {formatUtcTimestamp(evt.createdAt)}
        </span>
      ),
    },
    {
      key: 'inspect',
      header: 'Details',
      align: 'right',
      render: (evt) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedEvent(evt)}>
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Audit Logs']}
        title="Audit Logs"
        description="Inspect append-only redacted governance audit events across authentication, requests, approvals, and executions."
        actions={
          <>
            <EnvironmentBadge />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void fetchAudit()}
              disabled={loading || isRequestIdInvalid}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      <div
        role="status"
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] px-4 py-3 text-xs text-[#525252]"
      >
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0 text-[#080808]" aria-hidden="true" />
          <span>
            <strong className="text-[#080808]">Append-only audit trail:</strong> Read-only view of
            server-redacted events. Sensitive parameters are never reconstructed in the browser.
          </span>
        </div>
        <span className="font-mono text-[#080808] tabular-nums">
          Matching events: <strong>{error || isRequestIdInvalid ? '—' : total}</strong>
        </span>
      </div>

      <FilterBar
        searchValue={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          setPage(0);
        }}
        searchPlaceholder="Search event ID, request ID, event type, or actor..."
        filters={
          <>
            <div className="min-w-0">
              <label className="sr-only" htmlFor="audit-request-id-filter">
                Filter by Request UUID
              </label>
              <input
                id="audit-request-id-filter"
                type="text"
                value={requestIdInput}
                onChange={(e) => {
                  setRequestIdInput(e.target.value);
                  setPage(0);
                }}
                placeholder="Request UUID v4..."
                maxLength={36}
                className="h-10 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 font-mono text-xs text-[#080808] placeholder:font-sans placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none sm:w-52"
              />
            </div>

            <div className="min-w-0">
              <label className="sr-only" htmlFor="audit-event-type-filter">
                Filter by exact event type
              </label>
              <input
                id="audit-event-type-filter"
                type="text"
                list="audit-event-type-suggestions"
                value={eventTypeInput}
                onChange={(e) => {
                  setEventTypeInput(e.target.value);
                  setPage(0);
                }}
                placeholder="Exact eventType..."
                maxLength={64}
                className="h-10 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 font-mono text-xs text-[#080808] placeholder:font-sans placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none sm:w-48"
              />
              <datalist id="audit-event-type-suggestions">
                {COMMON_EVENT_TYPES.map((evtType) => (
                  <option key={evtType} value={evtType} />
                ))}
              </datalist>
            </div>

            <label className="sr-only" htmlFor="audit-page-size">
              Rows per page
            </label>
            <select
              id="audit-page-size"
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

            <Button
              size="sm"
              variant="secondary"
              onClick={handleClearFilters}
              disabled={!hasActiveFilters}
            >
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Filters
            </Button>
          </>
        }
      />

      {isRequestIdInvalid && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/8 px-4 py-3 text-xs font-medium text-[#B91C1C]"
        >
          Request ID filter must be a valid UUID v4 (e.g., 33333333-3333-4333-8333-333333333333),
          or clear the field to list all events.
        </div>
      )}

      {error ? (
        <ErrorState
          title={`Unable to load audit events (${error.code})`}
          message={error.message}
          onRetry={() => void fetchAudit()}
        />
      ) : !isRequestIdInvalid ? (
        <>
          <DataTable
            columns={columns}
            rows={events}
            rowKey={(evt) => evt.id}
            loading={loading}
            emptyTitle="No audit events match your filters"
            emptyDescription="Audit records will appear once governance events are recorded or when search/filter criteria are cleared."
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
      ) : null}

      {/* Audit Event Detail Drawer */}
      {selectedEvent && createPortal(
        <div
          ref={overlay}
          className="fixed inset-0 z-50 flex justify-end bg-[#080808]/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby={drawerId}
          onClick={() => setSelectedEvent(null)}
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
                  AUDIT EVENT RECORD (READ-ONLY)
                </p>
                <h2
                  id={drawerId}
                  className="mt-0.5 font-mono text-sm font-semibold text-[#080808] break-all"
                >
                  {selectedEvent.id}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                aria-label="Close audit event details"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#525252] hover:bg-[#F2F2EF] hover:text-[#080808]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4 text-xs sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="font-mono text-[10px] uppercase text-[#525252]">Event Type</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#080808] break-all">
                    {selectedEvent.eventType || 'UNKNOWN'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-mono text-[10px] uppercase text-[#525252]">Timestamp (UTC)</dt>
                  <dd className="mt-1 font-mono text-[#080808]">
                    {formatUtcTimestamp(selectedEvent.createdAt)}
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="font-mono text-[10px] uppercase text-[#525252]">Actor</dt>
                  <dd className="mt-1 font-mono text-[#080808] break-all">
                    {selectedEvent.actor || '—'}
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="font-mono text-[10px] uppercase text-[#525252]">Related Request UUID</dt>
                  <dd className="mt-1 font-mono text-[#080808] break-all">
                    {selectedEvent.requestId ?? 'None (system/agent-level event)'}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2">
                <p className="text-xs text-[#525252]">
                  Redacted event details from <code className="font-mono">GET /api/audit</code>.
                  Sensitive parameters remain omitted by the server.
                </p>
                <JsonViewer title="Redacted Event Details" data={selectedEvent.details ?? {}} />
              </div>
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </DashboardLayout>
  );
}
