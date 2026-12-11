import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useViewLifetime } from '../../auth/useViewLifetime';
import { listAgents, registerAgent, updateAgentStatus, type RegisterAgentResult } from '../../api/agents';
import { normalizeApiError, type NormalizedApiError } from '../../api/errors';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTable, type TableColumn } from '../../components/ui/DataTable';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { useToast } from '../../components/ui/Toast';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import type { Agent, AgentStatus } from '../../types/api';
import { useDebouncedValue } from '../../utils/useDebouncedValue';

export function AgentsPage() {
  const { pushToast } = useToast();
  const location = useLocation();
  const captureView = useViewLifetime();

  const [agents, setAgents] = useState<Agent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState<AgentStatus | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<NormalizedApiError | null>(null);

  // Registration modal state
  const [registerOpen, setRegisterOpen] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [registerValidation, setRegisterValidation] = useState<string | null>(null);
  const [registerApiError, setRegisterApiError] = useState<NormalizedApiError | null>(null);
  const [registering, setRegistering] = useState(false);
  const [registrationNeedsRefresh, setRegistrationNeedsRefresh] = useState(false);

  // One-time API key modal state (strictly transient in memory)
  const [createdResult, setCreatedResult] = useState<RegisterAgentResult | null>(null);
  const [revealKey, setRevealKey] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);
  const [acknowledgedSave, setAcknowledgedSave] = useState(false);
  const [closeWarning, setCloseWarning] = useState<string | null>(null);

  // Enable/Disable confirmation state
  const [pendingToggleAgent, setPendingToggleAgent] = useState<Agent | null>(null);
  const [toggling, setToggling] = useState(false);

  const requestSeqRef = useRef(0);
  const credentialRevision = useRef(0);
  const reconcileAfter = useRef(0);

  const clearOneTimeKeyState = useCallback(() => {
    credentialRevision.current++;
    setCreatedResult(null);
    setRevealKey(false);
    setKeyCopied(false);
    setAcknowledgedSave(false);
    setCloseWarning(null);
  }, []);

  // Wipe transient API key references on route change or unmount.
  useEffect(() => {
    return () => {
      clearOneTimeKeyState();
    };
  }, [location.pathname, clearOneTimeKeyState]);

  const fetchAgents = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const data = await listAgents({
          page,
          size,
          status: statusFilter,
          search: debouncedSearch,
          signal,
        });
        if (seq !== requestSeqRef.current) return;
        setAgents(data.items);
        setTotal(data.total);
        if (seq > reconcileAfter.current) setRegistrationNeedsRefresh(false);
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
    [page, size, statusFilter, debouncedSearch],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchAgents(controller.signal);
    return () => controller.abort();
  }, [fetchAgents]);

  function handleSearchChange(value: string) {
    setSearchInput(value);
    setPage(0);
  }

  function handleStatusFilterChange(value: AgentStatus | '') {
    setStatusFilter(value);
    setPage(0);
  }

  function openRegisterModal() {
    setAgentName('');
    setRegisterValidation(null);
    setRegisterApiError(null);
    setRegisterOpen(true);
  }

  function closeRegisterModal() {
    if (registering) return;
    setRegisterOpen(false);
    setAgentName('');
    setRegisterValidation(null);
    setRegisterApiError(null);
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (registering || registrationNeedsRefresh) return;
    const view = captureView();

    const trimmed = agentName.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setRegisterValidation('Agent name must be between 2 and 80 characters.');
      return;
    }

    setRegisterValidation(null);
    setRegisterApiError(null);
    setRegistering(true);

    try {
      const result = await registerAgent({ name: trimmed }, view.signal);
      if (!view.isCurrent()) return;
      credentialRevision.current++;
      setRegisterOpen(false);
      setAgentName('');
      setRevealKey(false);
      setKeyCopied(false);
      setAcknowledgedSave(false);
      setCloseWarning(null);
      setCreatedResult(result);
      void fetchAgents(view.signal);
      pushToast({
        tone: 'success',
        title: `Agent registered (${result.agent.agentCode})`,
        message: 'Copy the one-time API key now. It cannot be retrieved again.',
      });
    } catch (err) {
      if (!view.isCurrent()) return;
      const error = normalizeApiError(err);
      const ambiguous = error.kind === 'server' || error.isNetworkError;
      if (ambiguous) {
        reconcileAfter.current = requestSeqRef.current;
        setRegistrationNeedsRefresh(true);
      }
      setRegisterApiError(ambiguous ? { ...error,
        message: 'Registration could not be verified. The server may have created the agent. Close this dialog and refresh Agent Management to reconcile it.',
      } : error);
    } finally {
      if (view.isCurrent()) setRegistering(false);
    }
  }

  async function handleCopyKey() {
    if (!createdResult?.agent.apiKey) return;
    const view = captureView();
    const revision = credentialRevision.current;
    try {
      await navigator.clipboard.writeText(createdResult.agent.apiKey);
      if (!view.isCurrent() || revision !== credentialRevision.current) return;
      setKeyCopied(true);
      setCloseWarning(null);
    } catch {
      if (!view.isCurrent() || revision !== credentialRevision.current) return;
      pushToast({
        tone: 'error',
        title: 'Clipboard write failed',
        message: 'Reveal the key and copy it manually into agent/.env.',
      });
    }
  }

  function handleAttemptCloseKeyModal() {
    if (!acknowledgedSave) {
      setCloseWarning(
        'Confirm that you have transferred the API key to agent/.env before closing. The key cannot be retrieved again.',
      );
      return;
    }
    clearOneTimeKeyState();
  }

  async function handleConfirmToggleStatus() {
    if (!pendingToggleAgent || toggling) return;
    const view = captureView();
    const nextStatus: AgentStatus =
      pendingToggleAgent.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';

    setToggling(true);
    try {
      const updated = await updateAgentStatus(pendingToggleAgent.id, nextStatus, view.signal);
      if (!view.isCurrent()) return;
      setAgents((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      pushToast({
        tone: 'success',
        title: `${updated.agentCode} set to ${updated.status}`,
        message: `${updated.name} status updated on server.`,
      });
      setPendingToggleAgent(null);
    } catch (err) {
      if (!view.isCurrent()) return;
      const normalized = normalizeApiError(err);
      if (normalized.kind === 'server' || normalized.isNetworkError) {
        setPendingToggleAgent(null);
        void fetchAgents(view.signal);
      }
      pushToast({
        tone: 'error',
        title: `Status update failed (${normalized.code})`,
        message: normalized.kind === 'server' || normalized.isNetworkError
          ? 'The status change could not be verified. Reconcile the current agent status before submitting another change.'
          : normalized.message,
      });
    } finally {
      if (view.isCurrent()) setToggling(false);
    }
  }

  const columns: TableColumn<Agent>[] = [
    {
      key: 'agentCode',
      header: 'Code',
      render: (agent) => (
        <span className="font-mono text-xs font-semibold text-[#080808]">{agent.agentCode}</span>
      ),
    },
    {
      key: 'name',
      header: 'Agent Name',
      render: (agent) => <span className="font-medium text-[#080808]">{agent.name}</span>,
    },
    {
      key: 'id',
      header: 'Agent UUID',
      render: (agent) => <span className="font-mono text-xs text-[#525252]">{agent.id}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (agent) => <StatusBadge status={agent.status} />,
    },
    {
      key: 'actions',
      header: 'Lifecycle Action',
      align: 'right',
      render: (agent) => (
        <Button
          size="sm"
          variant={agent.status === 'ACTIVE' ? 'danger' : 'secondary'}
          disabled={toggling}
          onClick={() => setPendingToggleAgent(agent)}
        >
          {agent.status === 'ACTIVE' ? 'Disable' : 'Enable'}
        </Button>
      ),
    },
  ];

  const maskedKey = createdResult
    ? '•'.repeat(Math.min(36, Math.max(16, createdResult.agent.apiKey.length)))
    : '';

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Agent Management']}
        title="Agent Management"
        description="Register AI agents, deliver one-time API keys, and enable or disable agent identities."
        actions={
          <>
            <EnvironmentBadge />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void fetchAgents()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
            <Button size="sm" variant="primary" onClick={openRegisterModal}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Register Agent
            </Button>
          </>
        }
      />

      <FilterBar
        searchValue={searchInput}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Search by agent name or code..."
        filters={
          <>
            <label className="sr-only" htmlFor="agent-status-filter">
              Filter by agent status
            </label>
            <select
              id="agent-status-filter"
              value={statusFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value as AgentStatus | '')}
              className="h-10 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 text-xs font-medium text-[#080808] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="DISABLED">DISABLED</option>
            </select>

            <label className="sr-only" htmlFor="agent-page-size">
              Rows per page
            </label>
            <select
              id="agent-page-size"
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
          title={`Unable to load agents (${error.code})`}
          message={error.message}
          onRetry={() => void fetchAgents()}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={agents}
            rowKey={(agent) => agent.id}
            loading={loading}
            emptyTitle="No registered agents match your filters"
            emptyDescription="Register a new agent or clear search/status filters. Newly registered agents start with zero permissions."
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

      {/* Register Agent Modal */}
      <Modal
        open={registerOpen}
        onClose={closeRegisterModal}
        title="Register New AI Agent"
        description="Creates an ACTIVE agent identity with zero permissions by default."
        footer={
          <>
            <Button variant="secondary" onClick={closeRegisterModal} disabled={registering}>
              Cancel
            </Button>
            <Button type="submit" form="register-agent-form" loading={registering} disabled={registrationNeedsRefresh}>
              {registering ? 'Registering...' : 'Register Agent'}
            </Button>
          </>
        }
      >
        <form id="register-agent-form" onSubmit={handleRegisterSubmit} noValidate className="space-y-4">
          <div className="rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs text-[#525252]">
            <div className="flex items-start gap-2">
              <Bot className="mt-0.5 h-4 w-4 shrink-0 text-[#080808]" aria-hidden="true" />
              <span>
                Ordinary registration creates <strong>zero permission rows</strong>. Provision
                permissions via the backend or trusted fixture loader—never from the browser.
              </span>
            </div>
          </div>

          {registerValidation && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2.5 text-xs font-medium text-[#B91C1C]"
            >
              {registerValidation}
            </div>
          )}

          {registerApiError && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/8 px-3 py-2.5 text-xs text-[#B91C1C] break-words"
            >
              <strong>{registerApiError.code}:</strong> {registerApiError.message}
            </div>
          )}

          <div>
            <label htmlFor="new-agent-name" className="block text-xs font-medium text-[#080808]">
              Agent Display Name
            </label>
            <input
              id="new-agent-name"
              type="text"
              minLength={2}
              maxLength={80}
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              disabled={registering}
              placeholder="e.g., Operations Assistant"
              className="mt-1.5 h-11 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3.5 text-sm text-[#080808] placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
              required
              autoFocus
            />
            <p className="mt-1 text-[11px] text-[#525252]">2 to 80 characters. Backend assigns UUID and agentCode.</p>
          </div>
        </form>
      </Modal>

      {/* One-Time API Key Modal */}
      <Modal
        open={Boolean(createdResult)}
        onClose={handleAttemptCloseKeyModal}
        title="One-Time Agent API Key"
        description={
          createdResult
            ? `Agent ${createdResult.agent.agentCode} (${createdResult.agent.name})`
            : undefined
        }
        footer={
          <Button variant="primary" onClick={handleAttemptCloseKeyModal}>
            Close &amp; Clear Key Reference
          </Button>
        }
      >
        {createdResult && (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[#EAB308]/50 bg-[#EAB308]/12 p-3 text-xs text-[#854D0E]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="font-semibold">
                  Save this API key now. It is shown once and cannot be retrieved again.
                </p>
                <p>
                  Closing this dialog, navigating away, or signing out clears all in-app references
                  to this credential.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-2 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Agent UUID</dt>
                <dd className="mt-0.5 font-mono text-[#080808] break-all">{createdResult.agent.id}</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Response Cache Policy</dt>
                <dd className="mt-0.5 font-mono text-[#080808]">
                  {createdResult.cacheControlNoStore
                    ? 'Cache-Control: no-store verified'
                    : createdResult.cacheControlHeader ?? 'Header not exposed by browser CORS'}
                </dd>
              </div>
            </dl>

            <div className="dark-surface rounded-lg border border-[#303030] bg-[#171717] p-3.5 text-[#FFFFFF]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#B8B8B8]">
                  X-API-KEY CREDENTIAL
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRevealKey((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded border border-[#303030] bg-[#080808] px-2 py-1 font-mono text-[11px] text-[#B8B8B8] hover:text-[#FFFFFF]"
                  >
                    {revealKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {revealKey ? 'Hide' : 'Reveal'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyKey()}
                    className="inline-flex items-center gap-1 rounded border border-[#303030] bg-[#080808] px-2 py-1 font-mono text-[11px] text-[#B8B8B8] hover:text-[#FFFFFF]"
                  >
                    {keyCopied ? (
                      <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {keyCopied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <p className="overflow-x-auto font-mono text-xs text-[#F2F2EF] break-all">
                {revealKey ? createdResult.agent.apiKey : maskedKey}
              </p>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] p-3 text-xs text-[#525252]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#080808]" aria-hidden="true" />
              <span>
                <strong>Clipboard warning:</strong> Clipboard contents can be read or retained by
                other software or OS clipboard history. Browser code cannot clear the OS clipboard
                automatically or guarantee physical memory erasure. Paste directly into your
                Python agent&apos;s ignored <code className="font-mono">agent/.env</code> file.
              </span>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#D9D9D6] p-3 text-xs text-[#080808]">
              <input
                type="checkbox"
                checked={acknowledgedSave}
                onChange={(e) => {
                  setAcknowledgedSave(e.target.checked);
                  if (e.target.checked) setCloseWarning(null);
                }}
                className="mt-0.5 h-4 w-4 accent-[#080808]"
              />
              <span>
                I have transferred this API key privately and understand it cannot be shown again.
              </span>
            </label>

            {closeWarning && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {closeWarning}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Enable / Disable Confirmation */}
      <ConfirmDialog
        open={Boolean(pendingToggleAgent)}
        onClose={() => {
          if (!toggling) setPendingToggleAgent(null);
        }}
        onConfirm={() => void handleConfirmToggleStatus()}
        danger={pendingToggleAgent?.status === 'ACTIVE'}
        loading={toggling}
        title={
          pendingToggleAgent?.status === 'ACTIVE'
            ? `Disable ${pendingToggleAgent.agentCode}?`
            : `Enable ${pendingToggleAgent?.agentCode ?? 'Agent'}?`
        }
        description={
          pendingToggleAgent
            ? pendingToggleAgent.status === 'ACTIVE'
              ? `Disabling "${pendingToggleAgent.name}" (${pendingToggleAgent.agentCode}) causes subsequent proposals and executions from this agent to fail closed until re-enabled.`
              : `Re-enabling "${pendingToggleAgent.name}" (${pendingToggleAgent.agentCode}) sets its status back to ACTIVE.`
            : ''
        }
        confirmLabel={pendingToggleAgent?.status === 'ACTIVE' ? 'Disable Agent' : 'Enable Agent'}
      />
    </DashboardLayout>
  );
}
