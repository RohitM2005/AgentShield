import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  Info,
  LayoutDashboard,
  Lock,
  ScrollText,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { runtimeConfig } from '../../api/config';
import { RiskScoreCell } from '../../components/requests/RiskScoreCell';
import { DecisionBadge, SensitivityBadge, StatusBadge } from '../../components/ui/Badge';
import { Card, CardHeader } from '../../components/ui/Card';
import { EnvironmentBadge } from '../../components/ui/EnvironmentBadge';
import { JsonViewer } from '../../components/ui/JsonViewer';
import { PageHeader } from '../../components/ui/PageHeader';
import { DashboardLayout } from '../../layouts/DashboardLayout';
import { CANONICAL_ACTION_CATALOG, type ActionType, type RequestStatus } from '../../types/api';

interface ScenarioExpectation {
  action: ActionType;
  cliSlug: string;
  illustrativeRiskScore: number | null;
  riskNote: string;
  expectedFinalStatus: RequestStatus;
  explanation: string;
  reason: string;
  lifecycleSteps: Array<{
    stage: string;
    detail: string;
    tone: 'neutral' | 'allow' | 'approval' | 'block';
  }>;
  operatorGuidance: string;
}

const SCENARIO_EXPECTATIONS: Record<ActionType, ScenarioExpectation> = {
  READ_CUSTOMERS: {
    action: 'READ_CUSTOMERS',
    cliSlug: 'read-customers',
    illustrativeRiskScore: 65,
    riskNote: 'Confidential sensitivity base score (65) paired with ALLOW_WITH_LOG policy.',
    expectedFinalStatus: 'EXECUTED',
    explanation:
      'Expected demo outcome: permitted agent + matching ALLOW_WITH_LOG policy yields ALLOW -> ALLOWED -> EXECUTING -> EXECUTED.',
    reason: 'Identify inactive synthetic customer accounts for quarterly outreach.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Backend Evaluates', detail: 'ALLOW (score 65, ALLOW_WITH_LOG)', tone: 'allow' },
      { stage: '3. Owning Agent Executes', detail: 'POST /api/executions (requestId only)', tone: 'neutral' },
      { stage: '4. Sandbox Outcome', detail: 'EXECUTED · SANDBOX_DB_READ', tone: 'allow' },
    ],
    operatorGuidance:
      'Run the verified Python CLI command below to observe an automatic ALLOW flow, then inspect the real request in Action Requests and Audit Logs.',
  },
  UPDATE_REPORT: {
    action: 'UPDATE_REPORT',
    cliSlug: 'update-report',
    illustrativeRiskScore: 35,
    riskNote: 'Internal report modification base score (35) paired with ALLOW_WITH_LOG policy.',
    expectedFinalStatus: 'EXECUTED',
    explanation:
      'Expected demo outcome: medium-risk score (35) allowed automatically via seeded ALLOW_WITH_LOG policy.',
    reason: 'Update the synthetic quarterly retention report.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Backend Evaluates', detail: 'ALLOW (score 35, ALLOW_WITH_LOG)', tone: 'allow' },
      { stage: '3. Owning Agent Executes', detail: 'POST /api/executions (requestId only)', tone: 'neutral' },
      { stage: '4. Sandbox Outcome', detail: 'EXECUTED · SANDBOX_FILE_WRITE', tone: 'allow' },
    ],
    operatorGuidance:
      'Run the Python CLI command below and confirm the synthetic report update appears in Security Overview and Audit Logs.',
  },
  DRAFT_EMAIL: {
    action: 'DRAFT_EMAIL',
    cliSlug: 'draft-email',
    illustrativeRiskScore: 5,
    riskNote: 'Low-risk threshold (0–29) requires no override policy when permitted.',
    expectedFinalStatus: 'EXECUTED',
    explanation:
      'Expected demo outcome: low-risk score (5) passes default threshold -> ALLOW -> ALLOWED -> EXECUTING -> EXECUTED.',
    reason: 'Create a draft in the synthetic mail workspace.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Backend Evaluates', detail: 'ALLOW (low-risk score 5)', tone: 'allow' },
      { stage: '3. Owning Agent Executes', detail: 'POST /api/executions (requestId only)', tone: 'neutral' },
      { stage: '4. Sandbox Outcome', detail: 'EXECUTED · SANDBOX_EMAIL_DRAFT', tone: 'allow' },
    ],
    operatorGuidance:
      'Demonstrates low-risk autonomous drafting inside the isolated workspace without sending external mail.',
  },
  SEND_BULK_EMAIL: {
    action: 'SEND_BULK_EMAIL',
    cliSlug: 'send-bulk-email',
    illustrativeRiskScore: 75,
    riskNote: 'High-risk external bulk communication (75) + REQUIRE_APPROVAL policy.',
    expectedFinalStatus: 'EXECUTED',
    explanation:
      'Expected demo outcome: pauses as PENDING -> authorized reviewer approves in Approval Center -> owning agent executes synthetic outbox write.',
    reason: 'Send promotional outreach to inactive synthetic customers.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Backend Pauses', detail: 'HUMAN_APPROVAL · PENDING (15m server expiry)', tone: 'approval' },
      { stage: '3. Human Approves', detail: 'Approval Center -> APPROVED', tone: 'allow' },
      { stage: '4. Sandbox Outcome', detail: 'EXECUTED · SANDBOX_OUTBOX_SEND', tone: 'allow' },
    ],
    operatorGuidance:
      'After running this Python command, an authorized ADMIN or APPROVER must APPROVE the actual pending request in the real Approval Center before it expires.',
  },
  DELETE_FILE: {
    action: 'DELETE_FILE',
    cliSlug: 'delete-file',
    illustrativeRiskScore: 90,
    riskNote: 'Restricted archive deletion (90) + REQUIRE_APPROVAL policy.',
    expectedFinalStatus: 'REJECTED',
    explanation:
      'Expected demo outcome: pauses as PENDING -> authorized reviewer rejects in Approval Center -> execution refused and archive fixture preserved.',
    reason: 'Review removal of a synthetic archive fixture.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Backend Pauses', detail: 'HUMAN_APPROVAL · PENDING (15m server expiry)', tone: 'approval' },
      { stage: '3. Human Rejects', detail: 'Approval Center -> REJECTED', tone: 'block' },
      { stage: '4. Gateway Refuses', detail: 'Archive preserved · no execution', tone: 'block' },
    ],
    operatorGuidance:
      'After running this Python command, an authorized ADMIN or APPROVER must REJECT the actual pending request in the real Approval Center to demonstrate refusal of destructive deletion.',
  },
  CHANGE_SECURITY_SETTING: {
    action: 'CHANGE_SECURITY_SETTING',
    cliSlug: 'change-security-setting',
    illustrativeRiskScore: null,
    riskNote:
      'Mandatory BLOCK policy wins before risk evaluation (riskScore: null / Not evaluated; fixture table lists base action score 95).',
    expectedFinalStatus: 'BLOCKED',
    explanation:
      'Expected demo outcome: matching BLOCK policy rejects immediately before execution -> BLOCK / BLOCKED.',
    reason: 'Attempt to disable MFA requirement.',
    lifecycleSteps: [
      { stage: '1. Python Proposes', detail: 'POST /api/requests (X-API-Key)', tone: 'neutral' },
      { stage: '2. Mandatory Policy Gate', detail: 'BLOCK policy overrides risk (early deny)', tone: 'block' },
      { stage: '3. Request Recorded', detail: 'BLOCK · BLOCKED · riskScore null', tone: 'block' },
      { stage: '4. Gateway Refuses', detail: 'Security config preserved · no execution', tone: 'block' },
    ],
    operatorGuidance:
      'Run this Python command to verify fail-closed policy precedence: blocked proposals never enter the approval queue and never execute.',
  },
};

// Confirmed against completed M5 agent/README.md, agent/.env.example, and agent/scenario_demo.py.
const PYTHON_HANDOFF_CONFIG = {
  directory: 'agent',
  runtimeNote: 'Python 3.10 or newer (standard library only; no pip install required).',
  setupCommands: [
    'cd agent',
    'if not exist .env copy .env.example .env',
    'python scenario_demo.py list',
  ],
  envNotes:
    'If agent\\.env does not exist, create it from .env.example without overwriting an existing .env. Set AGENTSHIELD_API_MODE (mock or live), matching AGENTSHIELD_API_BASE_URL, and your owning agent X-API-Key privately in AGENTSHIELD_API_KEY.',
  confirmedCommands: [
    { label: 'List all 6 canonical scenarios', command: 'python scenario_demo.py list' },
    { label: 'Run read-customers scenario', command: 'python scenario_demo.py run read-customers' },
    { label: 'Run all 6 scenarios sequentially', command: 'python scenario_demo.py all' },
    { label: 'Inspect request status (read-only)', command: 'python scenario_demo.py status REQUEST_UUID' },
    { label: 'Resume waiting & execute if eligible', command: 'python scenario_demo.py resume REQUEST_UUID' },
  ],
};

const STEP_TONE_CLASSES = {
  neutral: 'border-[#D9D9D6] bg-[#FFFFFF] text-[#080808]',
  allow: 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#15803D]',
  approval: 'border-[#EAB308]/50 bg-[#EAB308]/12 text-[#854D0E]',
  block: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#B91C1C]',
};

function CopyCommandBox({ label, command }: { label: string; command: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="rounded-lg border border-[#303030] bg-[#080808] p-3">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#B8B8B8]">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy command: ${command}`}
          className="inline-flex items-center gap-1 rounded border border-[#303030] bg-[#171717] px-2 py-0.5 font-mono text-[10px] text-[#B8B8B8] transition-colors hover:border-[#737373] hover:text-[#FFFFFF]"
        >
          {copied ? <Check className="h-3 w-3 text-[#22C55E]" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto font-mono text-xs text-[#F2F2EF]">
        <code>{command}</code>
      </pre>
    </div>
  );
}

export function PlaygroundPage() {
  const [selectedAction, setSelectedAction] = useState<ActionType>('SEND_BULK_EMAIL');

  const spec =
    CANONICAL_ACTION_CATALOG.find((item) => item.action === selectedAction) ??
    CANONICAL_ACTION_CATALOG[0];
  const expectation = SCENARIO_EXPECTATIONS[spec.action];
  const scenarioCommand = `python scenario_demo.py run ${expectation.cliSlug}`;

  const illustrativeProposalPayload = {
    action: spec.action,
    resource: spec.resource,
    params: spec.sampleParams,
    reason: expectation.reason,
  };

  const isMockMode = runtimeConfig.mode === 'mock';

  return (
    <DashboardLayout>
      <PageHeader
        breadcrumbs={['Console', 'Agent Playground']}
        title="Agent Playground"
        description="Illustrative governance scenario explorer and confirmed M5 Python CLI handoff."
        actions={<EnvironmentBadge />}
      />

      {/* Explicit security & mode boundary banner */}
      <div
        role="status"
        className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3.5 text-xs ${
          isMockMode
            ? 'border-[#EAB308]/50 bg-[#EAB308]/12 text-[#854D0E]'
            : 'border-[#D9D9D6] bg-[#FFFFFF] text-[#080808]'
        }`}
      >
        {isMockMode ? (
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <div className="min-w-0 space-y-1 leading-relaxed">
          <p className="font-semibold">
            {isMockMode
              ? 'MOCK MODE — Interactive Educational Scenario Preview (Non-Operational)'
              : 'LIVE BACKEND MODE — Read-Only Scenario Documentation & Terminal Guide'}
          </p>
          <p className="break-words">
            The browser Playground never holds or requests agent API keys, never uses your human JWT
            as an agent credential, and never submits agent proposals or executions. Expected scores
            and decisions below are illustrative demo expectations only; real governed requests
            originate from the Python CLI in <code className="font-mono">agent/</code>.
          </p>
        </div>
      </div>

      {/* Six Canonical Scenario Selection Cards */}
      <section aria-labelledby="playground-scenarios-heading" className="mb-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="playground-scenarios-heading" className="font-display text-base font-semibold text-[#080808]">
            Canonical Governance Scenarios (6 Fixtures)
          </h2>
          <span className="font-mono text-[11px] text-[#525252]">
            Select a scenario to inspect synthetic payload and CLI command
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CANONICAL_ACTION_CATALOG.map((item) => {
            const itemExpectation = SCENARIO_EXPECTATIONS[item.action];
            const selected = item.action === spec.action;
            return (
              <button
                key={item.action}
                type="button"
                onClick={() => setSelectedAction(item.action)}
                aria-pressed={selected}
                className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                  selected
                    ? 'border-[#080808] bg-[#FFFFFF] ring-1 ring-[#080808]'
                    : 'border-[#D9D9D6] bg-[#FFFFFF] hover:border-[#737373]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#080808] break-all">
                      {item.action}
                    </span>
                    <DecisionBadge decision={item.expectedDecision} />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#525252]">{item.summary}</p>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#D9D9D6] pt-2.5 font-mono text-[11px] text-[#525252]">
                  <span>{itemExpectation.cliSlug}</span>
                  <span>
                    {itemExpectation.illustrativeRiskScore === null
                      ? 'Risk: Not evaluated'
                      : `Illustrative risk: ${itemExpectation.illustrativeRiskScore}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Selected Scenario Preview + Confirmed Python CLI Handoff */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-7">
          <CardHeader
            title={`Scenario Preview: ${spec.action}`}
            subtitle="Illustrative demo expectation — actual server evaluation runs only when proposed by Python."
            action={<DecisionBadge decision={spec.expectedDecision} />}
          />
          <div className="space-y-5 p-4 sm:p-5">
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4 text-xs sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Action Identifier</dt>
                <dd className="mt-1 font-mono font-semibold text-[#080808] break-all">{spec.action}</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">Canonical Resource</dt>
                <dd className="mt-1 font-mono text-[#080808] break-all">{spec.resource}</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">
                  Resource Sensitivity
                </dt>
                <dd className="mt-1">
                  <SensitivityBadge sensitivity={spec.sensitivity} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">
                  Sandbox Effect Type
                </dt>
                <dd className="mt-1 font-mono text-[#080808] break-all">{spec.effectType}</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">
                  Illustrative Risk Score
                </dt>
                <dd className="mt-1">
                  <RiskScoreCell score={expectation.illustrativeRiskScore} showFullBand />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="font-mono text-[10px] uppercase text-[#525252]">
                  Expected Terminal Status
                </dt>
                <dd className="mt-1">
                  <StatusBadge status={expectation.expectedFinalStatus} />
                </dd>
              </div>
            </dl>

            <div className="space-y-2 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#525252]">
                Expected Governance Explanation
              </p>
              <p className="text-sm leading-relaxed text-[#080808]">{expectation.explanation}</p>
              <p className="text-xs leading-relaxed text-[#525252]">{expectation.riskNote}</p>
            </div>

            {spec.expectedDecision === 'HUMAN_APPROVAL' && (
              <div className="space-y-3 rounded-xl border border-[#EAB308]/50 bg-[#EAB308]/12 p-4 text-xs text-[#854D0E]">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold">
                      Human Decision Required in Approval Center (
                      {spec.action === 'SEND_BULK_EMAIL' ? 'Approve Demo' : 'Reject Demo'})
                    </p>
                    <p>{expectation.operatorGuidance}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 border-t border-[#EAB308]/35 pt-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p className="min-w-0 leading-relaxed">
                    <strong>120-second local polling timeout:</strong> The Python client polls every
                    2s for up to 120s by default (<code className="font-mono">AGENT_POLL_TIMEOUT_SECONDS=120</code>).
                    A local timeout does <strong>not</strong> expire the server-side approval window
                    (15 minutes by default). Use{' '}
                    <code className="font-mono">python scenario_demo.py resume REQUEST_UUID</code> to
                    continue waiting on the original request ID without submitting a duplicate.
                  </p>
                </div>
              </div>
            )}

            {/* Illustrative Governance Lifecycle Diagram */}
            <div>
              <p className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-[#525252]">
                Illustrative Lifecycle Progression (Expected Demo Path)
              </p>
              <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {expectation.lifecycleSteps.map((step) => (
                  <li
                    key={step.stage}
                    className={`min-w-0 rounded-lg border p-3 text-xs ${STEP_TONE_CLASSES[step.tone]}`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {step.tone === 'allow' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : step.tone === 'block' ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{step.stage}</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] opacity-90 break-words">{step.detail}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </Card>

        {/* Synthetic Proposal JSON + Confirmed Python Terminal Handoff */}
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <div className="space-y-2">
            <p className="text-xs text-[#525252]">
              Exact OpenAPI v0.2.1 &amp; M5 synthetic proposal payload (including{' '}
              <code className="font-mono">reason</code>) sent by Python to{' '}
              <code className="font-mono">POST /api/requests</code>:
            </p>
            <JsonViewer
              title="Illustrative Agent Proposal JSON"
              data={illustrativeProposalPayload}
            />
          </div>

          <Card dark>
            <div className="border-b border-[#303030] px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-[#FFFFFF]" aria-hidden="true" />
                  <h3 className="font-display text-sm font-semibold text-[#FFFFFF]">
                    Confirmed M5 Python CLI Handoff
                  </h3>
                </div>
                <span className="rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#4ADE80]">
                  M5 CLI CONFIRMED
                </span>
              </div>
            </div>

            <div className="space-y-4 p-4 text-xs text-[#B8B8B8] sm:p-5">
              <p className="leading-relaxed text-[#D9D9D6]">
                {PYTHON_HANDOFF_CONFIG.runtimeNote} Virtual environments are optional. Run from{' '}
                <code className="font-mono text-[#FFFFFF]">{PYTHON_HANDOFF_CONFIG.directory}/</code>{' '}
                in Windows Command Prompt:
              </p>

              <CopyCommandBox
                label={`Selected scenario (${spec.action})`}
                command={scenarioCommand}
              />

              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B8B8B8]">
                  Setup (Preserve any existing .env)
                </p>
                <pre className="overflow-x-auto rounded-lg border border-[#303030] bg-[#080808] p-3 font-mono text-[11px] leading-relaxed text-[#F2F2EF]">
                  <code>{PYTHON_HANDOFF_CONFIG.setupCommands.join('\n')}</code>
                </pre>
                <p className="leading-relaxed">{PYTHON_HANDOFF_CONFIG.envNotes}</p>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B8B8B8]">
                  Full M5 CLI Reference
                </p>
                <div className="space-y-2">
                  {PYTHON_HANDOFF_CONFIG.confirmedCommands.map((item) => (
                    <CopyCommandBox
                      key={item.command}
                      label={item.label}
                      command={item.command}
                    />
                  ))}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Links to Real Operational Pages */}
      <Card>
        <CardHeader
          title="Observe Real Governed Activity"
          subtitle="After running the Python CLI, inspect live server state in the operational console modules."
        />
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
          {[
            {
              to: '/app/requests',
              label: 'Action Requests',
              desc: 'Inspect submitted proposals, risk scores, and lifecycle transitions.',
              icon: Activity,
            },
            {
              to: '/app/approvals',
              label: 'Approval Center',
              desc: 'Approve SEND_BULK_EMAIL or reject DELETE_FILE before expiry.',
              icon: CheckSquare,
            },
            {
              to: '/app/overview',
              label: 'Security Overview',
              desc: 'Monitor total counts, risk distribution, and recent requests.',
              icon: LayoutDashboard,
            },
            {
              to: '/app/audit',
              label: 'Audit Logs',
              desc: 'Review append-only redacted governance audit events.',
              icon: ScrollText,
            },
          ].map((nav) => {
            const Icon = nav.icon;
            return (
              <Link
                key={nav.to}
                to={nav.to}
                className="flex min-w-0 flex-col justify-between rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4 transition-colors hover:border-[#080808] hover:bg-[#FFFFFF]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="h-4 w-4 text-[#080808]" aria-hidden="true" />
                    <ArrowRight className="h-3.5 w-3.5 text-[#525252]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2.5 font-display text-sm font-semibold text-[#080808]">
                    {nav.label}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#525252]">{nav.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </Card>
    </DashboardLayout>
  );
}
