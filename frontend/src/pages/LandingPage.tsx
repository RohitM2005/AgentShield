import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  Lock,
  Menu,
  Shield,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AgentShieldMark } from '../components/artwork/AgentShieldMark';
import { ContourWaves } from '../components/artwork/ContourWaves';
import { MetallicSphere } from '../components/artwork/MetallicSphere';
import { VortexPreviewCard } from '../components/artwork/VortexPreviewCard';
import { DecisionBadge, DualDotIndicator } from '../components/ui/Badge';
import { JsonViewer } from '../components/ui/JsonViewer';
import { CANONICAL_ACTION_CATALOG } from '../types/api';

interface ArchitectureStage {
  id: string;
  step: string;
  title: string;
  actor: string;
  endpoint: string;
  summary: string;
  invariants: string[];
  payloadTitle: string;
  payload: Record<string, unknown>;
}

const ARCHITECTURE_STAGES: ArchitectureStage[] = [
  {
    id: 'propose',
    step: '01',
    title: 'Agent Proposes Action',
    actor: 'Python Agent (X-API-Key)',
    endpoint: 'POST /api/requests',
    summary:
      'The Python agent sends only the action identifier, canonical resource ID, structured parameters, and reason. It never supplies risk scores, sensitivity, or approval state.',
    invariants: [
      'Authenticated via high-entropy X-API-Key hashed at rest',
      'Unexpected or spoofed fields rejected with HTTP 400',
      'Fails closed if the governance gateway is unreachable',
    ],
    payloadTitle: 'Illustrative Proposal (OpenAPI v0.2.1)',
    payload: {
      action: 'SEND_BULK_EMAIL',
      resource: 'bulk-mailer',
      params: {
        campaignId: 'Q4-REACTIVATION',
        recipientSegment: 'INACTIVE',
        recipientCount: 250,
        subject: 'Synthetic Quarterly Check-In',
        bodyPreview: 'Sandbox outreach preview.',
      },
      reason: 'Send synthetic campaign to inactive cohort.',
    },
  },
  {
    id: 'evaluate',
    step: '02',
    title: 'Policy & Risk Engine Decides',
    actor: 'Governance Backend',
    endpoint: '8-Step Decision Order',
    summary:
      'The backend checks agent status, exact permission rows, and blocking policies before computing risk (0–100) exclusively from trusted database records.',
    invariants: [
      'Disabled agent, missing permission, or BLOCK policy overrides low score',
      'Decisions are strictly ALLOW, BLOCK, or HUMAN_APPROVAL',
      'Request frozen with canonical UTF-8 SHA-256 hash',
    ],
    payloadTitle: 'Illustrative Decision Record',
    payload: {
      decision: 'HUMAN_APPROVAL',
      status: 'PENDING',
      riskScore: 75,
      riskFactors: ['CONFIDENTIAL resource sensitivity', 'External bulk communication (+75)'],
      explanation: 'Bulk outreach matches REQUIRE_APPROVAL policy and high-risk threshold.',
      expiresAt: '2026-12-10T12:15:00Z',
    },
  },
  {
    id: 'approve',
    step: '03',
    title: 'Human Approval Gate',
    actor: 'ADMIN / APPROVER (JWT)',
    endpoint: 'POST /api/approvals/{requestId}/decision',
    summary:
      'Pending high-risk actions pause until an authenticated reviewer inspects the exact stored parameters, risk explanation, and expiry window.',
    invariants: [
      'Approval binds to one exact requestId and SHA-256 hash',
      'Default 15-minute expiry enforced server-side (HTTP 410 on expiry)',
      'Concurrent decisions serialized so only one reviewer wins (HTTP 409)',
    ],
    payloadTitle: 'Illustrative Approval Decision',
    payload: {
      decision: 'APPROVE',
      comment: 'Verified synthetic recipient segment and approved sandbox outbox write.',
    },
  },
  {
    id: 'execute',
    step: '04',
    title: 'Trusted Sandbox Execution',
    actor: 'Owning Agent -> Gateway',
    endpoint: 'POST /api/executions',
    summary:
      'The owning agent submits requestId only. The gateway re-verifies status, permissions, policies, and expiry, atomically claims EXECUTING, and runs the stored sandbox tool once.',
    invariants: [
      'Replacement execution parameters never accepted from agent',
      'Atomic EXECUTING claim prevents replay and duplicate runs',
      'Failures record FAILED with no silent automatic retry',
    ],
    payloadTitle: 'Illustrative Execution Outcome',
    payload: {
      executionId: '44444444-4444-4444-8444-444444444444',
      requestId: '33333333-3333-4333-8333-333333333333',
      status: 'EXECUTED',
      executedAt: '2026-12-10T12:05:00Z',
      result: {
        summary: 'Queued 250 synthetic recipients into sandbox outbox table (simulated).',
        effectType: 'SANDBOX_OUTBOX_SEND',
        simulated: true,
      },
    },
  },
];

const GOVERNANCE_PILLARS = [
  {
    title: 'Zero Client Trust',
    body: 'Identity, permissions, sensitivity, and risk are derived exclusively on the server; spoofed fields return HTTP 400.',
  },
  {
    title: 'Policy Precedence',
    body: 'Missing permissions and BLOCK policies fail closed regardless of how low an action risk score appears.',
  },
  {
    title: 'Human Approval',
    body: 'High-risk requests enter a 15-minute expiring queue bound to one exact request ID and SHA-256 hash.',
  },
  {
    title: 'Trusted Sandbox',
    body: 'Only the gateway executes allowlisted synthetic tools; the agent never holds database or file credentials.',
  },
  {
    title: 'Append-Only Audit',
    body: 'Every proposal, denial, approval, rejection, execution, and failure writes a redacted audit event.',
  },
];

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState<string>('propose');
  const [selectedActionIdx, setSelectedActionIdx] = useState<number>(3);

  const activeStage =
    ARCHITECTURE_STAGES.find((stage) => stage.id === selectedStageId) ?? ARCHITECTURE_STAGES[0];
  const activeAction = CANONICAL_ACTION_CATALOG[selectedActionIdx] ?? CANONICAL_ACTION_CATALOG[0];

  useEffect(() => {
    const elements = document.querySelectorAll('.scroll-reveal');
    if (!('IntersectionObserver' in window)) {
      elements.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <div className="min-h-screen w-full bg-[#F2F2EF] text-[#080808]">
      {/* Dark Monochrome Hero Section */}
      <div className="dark-surface relative overflow-hidden bg-[#080808] text-[#FFFFFF]">
        {/* Atmospheric upper silver-mist gradient inspired by reference */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 85% 55% at 50% 0%, rgba(217,217,214,0.34) 0%, rgba(115,115,115,0.16) 40%, rgba(8,8,8,0.96) 80%)',
          }}
          aria-hidden="true"
        />

        {/* Minimal Top Navigation */}
        <header className="relative z-20 mx-auto flex h-20 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="inline-flex min-w-0 items-center gap-2.5 text-[#FFFFFF]">
            <AgentShieldMark variant="light" className="h-7 w-7 shrink-0" />
            <span className="truncate font-display text-lg font-semibold tracking-tight">
              AgentShield
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 text-sm text-[#D9D9D6] md:flex">
            <a href="#architecture" className="transition-colors hover:text-[#FFFFFF]">
              Architecture
            </a>
            <a href="#actions" className="transition-colors hover:text-[#FFFFFF]">
              Canonical Actions
            </a>
            <a href="#workflow" className="transition-colors hover:text-[#FFFFFF]">
              Approval Flow
            </a>
            <a href="#security" className="transition-colors hover:text-[#FFFFFF]">
              Security
            </a>
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <Link
              to="/preview"
              className="rounded-full border border-[#FFFFFF]/20 px-3.5 py-1.5 text-xs font-medium text-[#D9D9D6] transition-colors hover:border-[#FFFFFF]/60 hover:text-[#FFFFFF]"
            >
              UI Shell Preview
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#FFFFFF]/45 bg-[#FFFFFF]/10 px-4 py-1.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#FFFFFF] hover:text-[#080808]"
            >
              Launch Console
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="landing-mobile-nav"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#FFFFFF]/30 text-[#FFFFFF] md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div
            id="landing-mobile-nav"
            className="relative z-20 border-y border-[#303030] bg-[#171717] px-4 py-4 sm:px-6 md:hidden"
          >
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1 text-sm text-[#FFFFFF]">
              {[
                { href: '#architecture', label: 'Architecture' },
                { href: '#actions', label: 'Canonical Actions' },
                { href: '#workflow', label: 'Approval Flow' },
                { href: '#security', label: 'Security' },
              ].map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 text-sm text-[#FFFFFF] hover:bg-[#303030]/60"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-2 flex flex-col gap-2.5 border-t border-[#303030] pt-3 sm:flex-row">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#FFFFFF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#080808]"
                >
                  Launch Console
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  to="/preview"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#FFFFFF]/30 px-4 py-2 text-xs text-[#FFFFFF]"
                >
                  UI Shell Preview
                </Link>
              </div>
            </nav>
          </div>
        )}

        {/* Hero Artwork & Editorial Typography */}
        <section className="relative z-10 mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8 sm:pb-20 lg:px-8 lg:pt-12 lg:pb-28">
          <div className="relative flex flex-col items-center text-center">
            <p className="animate-reveal-up font-mono text-[10px] uppercase tracking-[0.18em] text-[#D9D9D6] sm:text-[11px] sm:tracking-[0.22em]">
              AI AGENT SECURITY &amp; GOVERNANCE PLATFORM
            </p>

            {/* Centered Metallic Sphere */}
            <div className="relative mt-5 flex items-center justify-center sm:mt-6">
              <MetallicSphere size="hero" />
            </div>

            {/* Editorial Headline & Supporting Copy */}
            <h1 className="animate-reveal-delay-1 relative z-10 -mt-4 max-w-4xl font-display text-[32px] leading-[1.08] font-semibold tracking-tight text-[#FFFFFF] sm:-mt-8 sm:text-5xl md:text-6xl lg:-mt-10 lg:text-[68px] lg:leading-[1.04]">
              Intelligence. Under control.
            </h1>

            <p className="animate-reveal-delay-2 relative z-10 mt-4 max-w-2xl text-sm leading-relaxed text-[#D9D9D6] sm:mt-5 sm:text-base lg:text-lg">
              Secure, monitor and govern autonomous AI agents before their actions become
              consequences.
            </p>

            <div className="animate-reveal-delay-3 relative z-10 mt-7 flex w-full max-w-sm flex-col items-stretch justify-center gap-3 sm:mt-8 sm:max-w-none sm:flex-row sm:items-center sm:gap-4">
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#FFFFFF] bg-[#FFFFFF] px-6 text-sm font-medium text-[#080808] transition-all duration-150 hover:bg-[#F2F2EF]"
              >
                Launch Console
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <a
                href="#architecture"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#FFFFFF]/35 bg-transparent px-6 text-sm font-medium text-[#FFFFFF] transition-all duration-150 hover:border-[#FFFFFF] hover:bg-[#FFFFFF]/10"
              >
                Explore Platform
              </a>
            </div>
          </div>

          {/* Flowing Monochrome Contour Waves across lower hero horizon */}
          <ContourWaves className="pointer-events-none absolute inset-x-0 bottom-0 h-44 w-full opacity-90 sm:h-60 lg:h-72" />

          {/* Reference-inspired 4-column summary strip over lower dark crest */}
          <div className="relative z-10 mt-12 grid grid-cols-1 gap-6 border-t border-[#FFFFFF]/15 pt-8 sm:mt-16 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Agent Proposes',
                desc: 'Python agent submits structured actions via X-API-Key only.',
                href: '#architecture',
                cta: 'See proposal flow',
              },
              {
                label: 'Backend Decides',
                desc: 'Server derives permissions, sensitivity, policy, and risk score.',
                href: '#actions',
                cta: 'View 6 actions',
              },
              {
                label: 'Human Approves',
                desc: 'High-risk requests wait in an expiring ADMIN/APPROVER queue.',
                href: '#workflow',
                cta: 'Approval rules',
              },
              {
                label: 'Gateway Executes',
                desc: 'Atomic EXECUTING lock runs allowlisted synthetic tools once.',
                href: '#security',
                cta: 'Security spec',
              },
            ].map((item) => (
              <div key={item.label} className="flex min-w-0 flex-col justify-between gap-3 sm:gap-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-[#FFFFFF]">{item.label}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#B8B8B8]">{item.desc}</p>
                </div>
                <div>
                  <a
                    href={item.href}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-[#FFFFFF]/30 px-3.5 py-1 font-mono text-[11px] text-[#D9D9D6] transition-colors hover:border-[#FFFFFF] hover:text-[#FFFFFF]"
                  >
                    {item.cta}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Dark-to-Light Structural Split: Governance Pillars + Embedded Vortex Preview */}
      <section className="scroll-reveal border-b border-[#D9D9D6] bg-[#F2F2EF]">
        <div className="mx-auto grid max-w-7xl grid-cols-1 lg:grid-cols-12">
          <div className="min-w-0 px-4 py-12 sm:px-6 sm:py-14 lg:col-span-8 lg:border-r lg:border-[#D9D9D6] lg:px-8 lg:py-16">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-3 sm:mb-10">
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#525252]">
                  GOVERNANCE ARCHITECTURE
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#080808] sm:text-3xl">
                  The agent proposes. The backend decides.
                </h2>
              </div>
              <span className="font-mono text-xs text-[#525252]">Contract v0.2.1 · MVP Design</span>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-8 lg:grid-cols-3">
              {GOVERNANCE_PILLARS.map((pillar) => (
                <div key={pillar.title} className="min-w-0 space-y-2.5">
                  <DualDotIndicator />
                  <h3 className="font-display text-base font-semibold text-[#080808]">
                    {pillar.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#525252] break-words">{pillar.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex min-w-0 items-center px-4 py-8 sm:px-6 sm:py-10 lg:col-span-4 lg:px-8 lg:py-16">
            <VortexPreviewCard />
          </div>
        </div>
      </section>

      {/* Interactive Architecture Visualization */}
      <section id="architecture" className="scroll-reveal border-b border-[#D9D9D6] bg-[#FFFFFF] py-12 sm:py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#525252]">
              INTERACTIVE SYSTEM FLOW
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#080808] sm:text-3xl">
              Inspect each enforcement boundary
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#525252]">
              Select any stage in the AgentShield pipeline to review responsibilities and contract
              schemas. Examples below reflect OpenAPI v0.2.1 design specs (backend integration
              scheduled for later phases).
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 sm:mt-10 lg:grid-cols-12">
            <div className="min-w-0 space-y-3 lg:col-span-5">
              {ARCHITECTURE_STAGES.map((stage) => {
                const selected = stage.id === activeStage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setSelectedStageId(stage.id)}
                    aria-pressed={selected}
                    className={`w-full min-w-0 rounded-xl border p-4 text-left transition-colors duration-150 ${
                      selected
                        ? 'border-[#080808] bg-[#080808] text-[#FFFFFF]'
                        : 'border-[#D9D9D6] bg-[#F2F2EF] text-[#080808] hover:border-[#737373] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                      <span
                        className={`font-mono text-[11px] uppercase tracking-wider ${
                          selected ? 'text-[#B8B8B8]' : 'text-[#525252]'
                        }`}
                      >
                        Stage {stage.step} · {stage.actor}
                      </span>
                      <span
                        className={`font-mono text-[11px] break-all sm:text-right sm:break-normal ${
                          selected ? 'text-[#D9D9D6]' : 'text-[#525252]'
                        }`}
                      >
                        {stage.endpoint}
                      </span>
                    </div>
                    <h3 className="mt-1.5 font-display text-base font-semibold">{stage.title}</h3>
                  </button>
                );
              })}
            </div>

            <div className="min-w-0 space-y-5 rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4 sm:p-6 lg:col-span-7">
              <div className="min-w-0">
                <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#525252] break-all sm:break-normal">
                  {activeStage.endpoint}
                </span>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#080808]">
                  {activeStage.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#525252]">
                  {activeStage.summary}
                </p>
              </div>

              <ul className="space-y-2 border-y border-[#D9D9D6] py-4">
                {activeStage.invariants.map((rule) => (
                  <li key={rule} className="flex items-start gap-2.5 text-sm text-[#080808]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#080808]" aria-hidden="true" />
                    <span className="min-w-0 break-words">{rule}</span>
                  </li>
                ))}
              </ul>

              <JsonViewer title={activeStage.payloadTitle} data={activeStage.payload} />
            </div>
          </div>
        </div>
      </section>

      {/* Six Canonical Actions */}
      <section id="actions" className="scroll-reveal border-b border-[#D9D9D6] bg-[#F2F2EF] py-12 sm:py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#525252]">
                CANONICAL RESOURCE MAPPINGS
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#080808] sm:text-3xl">
                Six governed actions, strict validation
              </h2>
              <p className="mt-2 text-sm text-[#525252]">
                Every action maps 1-to-1 to a canonical resource and sandbox operation type. Unknown
                actions or unexpected parameters are rejected with HTTP 400.
              </p>
            </div>
            <span className="font-mono text-xs text-[#525252]">
              Thresholds: 0–29 Low · 30–69 Medium · 70–100 High
            </span>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
              {CANONICAL_ACTION_CATALOG.map((spec, idx) => {
                const selected = idx === selectedActionIdx;
                return (
                  <button
                    key={spec.action}
                    type="button"
                    onClick={() => setSelectedActionIdx(idx)}
                    aria-pressed={selected}
                    className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                      selected
                        ? 'border-[#080808] bg-[#FFFFFF] ring-1 ring-[#080808]'
                        : 'border-[#D9D9D6] bg-[#FFFFFF] hover:border-[#737373]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#080808] break-all sm:text-xs">
                          {spec.action}
                        </span>
                        <DecisionBadge decision={spec.expectedDecision} />
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#525252]">{spec.summary}</p>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#D9D9D6] pt-2.5 font-mono text-[11px] text-[#525252]">
                      <span>{spec.resource}</span>
                      <span className="tabular-nums">Demo score: {spec.demoScore}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="dark-surface flex min-w-0 flex-col justify-between rounded-xl border border-[#303030] bg-[#171717] p-4 text-[#FFFFFF] sm:p-6 lg:col-span-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303030] pb-3">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#B8B8B8]">
                    SELECTED ACTION SPEC
                  </span>
                  <DecisionBadge decision={activeAction.expectedDecision} />
                </div>

                <h3 className="mt-4 font-mono text-base font-semibold text-[#FFFFFF] break-all sm:text-lg">
                  {activeAction.action}
                </h3>
                <p className="mt-1.5 text-sm text-[#B8B8B8]">{activeAction.summary}</p>

                <dl className="mt-5 grid grid-cols-1 gap-3 rounded-lg border border-[#303030] bg-[#080808] p-3.5 text-xs sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase text-[#737373]">Resource</dt>
                    <dd className="mt-0.5 font-mono text-[#FFFFFF] break-words">{activeAction.resource}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase text-[#737373]">Effect Type</dt>
                    <dd className="mt-0.5 font-mono text-[#FFFFFF] break-all">{activeAction.effectType}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase text-[#737373]">Sensitivity</dt>
                    <dd className="mt-0.5 font-mono text-[#FFFFFF]">{activeAction.sensitivity}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase text-[#737373]">Policy Rule</dt>
                    <dd className="mt-0.5 font-mono text-[#FFFFFF] break-words">{activeAction.policyLabel}</dd>
                  </div>
                </dl>
              </div>

              <div className="mt-5 min-w-0">
                <JsonViewer title="Validated Parameter Example" data={activeAction.sampleParams} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Human Approval Workflow & Security Design */}
      <section id="workflow" className="scroll-reveal border-b border-[#D9D9D6] bg-[#FFFFFF] py-12 sm:py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-10">
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#525252]">
                HUMAN-IN-THE-LOOP APPROVAL
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#080808] sm:text-3xl">
                Every approval binds to one immutable request
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#525252]">
                Approvals cannot be reused, extended silently, or replayed. Once a reviewer decides,
                the trusted gateway verifies current permissions, policy rules, and hash integrity
                before claiming execution atomically.
              </p>

              <div className="mt-6 space-y-3">
                {[
                  {
                    icon: Lock,
                    title: 'Canonical SHA-256 Request Binding',
                    text: 'Parameters are hashed on submission so an agent cannot swap targets after approval.',
                  },
                  {
                    icon: FileCheck2,
                    title: '15-Minute Expiry & Single-Winner Lock',
                    text: 'Expired approvals return HTTP 410; concurrent reviewer clicks resolve cleanly with HTTP 409.',
                  },
                  {
                    icon: Terminal,
                    title: 'Live Playground Isolation',
                    text: 'Browser Playground runs synthetic scenarios only in mock mode; live MVP actions run in the Python terminal without browser API keys.',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex min-w-0 items-start gap-3.5 rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-4"
                    >
                      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#080808]" aria-hidden="true" />
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-semibold text-[#080808]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-[#525252]">{item.text}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div id="security" className="min-w-0 rounded-xl border border-[#D9D9D6] bg-[#F2F2EF] p-5 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Shield className="h-5 w-5 shrink-0 text-[#080808]" aria-hidden="true" />
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#525252]">
                  PLANNED SECURITY GUARANTEES &amp; HONEST MVP SCOPE
                </p>
              </div>
              <h3 className="mt-3 font-display text-2xl font-semibold text-[#080808]">
                Built to fail closed, documented honestly
              </h3>

              <div className="mt-5 space-y-3 text-sm text-[#080808]">
                <div className="rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] p-4">
                  <p className="font-medium">Planned Runtime Enforcement (Phases 02–07)</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#525252] break-words">
                    Short-lived in-memory admin/approver JWT, one-time agent API key delivery,
                    restricted <code className="font-mono break-all">agentshield_app</code> database
                    role, atomic <code className="font-mono">EXECUTING</code> transitions, and
                    synthetic sandbox tools with zero real email or arbitrary shell access.
                  </p>
                </div>

                <div className="rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] p-4">
                  <p className="font-medium">Current Phase 01 Status</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#525252]">
                    This public site and UI shell represent Phase 01 frontend foundations. Mock API
                    wiring, Python scenario execution, and Spring Boot PostgreSQL enforcement are
                    not yet active.
                  </p>
                </div>

                <div className="flex items-start gap-2.5 rounded-lg border border-[#D9D9D6] bg-[#FFFFFF] p-4">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#525252]" aria-hidden="true" />
                  <p className="min-w-0 text-xs leading-relaxed text-[#525252]">
                    <strong className="text-[#080808]">Deferred after review:</strong> Gemini Flash
                    function calling, ESP32 hardware approval, ML risk suggestions, MCP integration,
                    and interactive policy editing.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA & Footer */}
      <footer className="dark-surface bg-[#080808] text-[#FFFFFF]">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 border-b border-[#303030] pb-10 md:flex-row md:items-center md:pb-12">
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#B8B8B8]">
                READY FOR GOVERNANCE REVIEW
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#FFFFFF] sm:text-3xl">
                Keep autonomous actions under verifiable control.
              </h2>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#FFFFFF] bg-[#FFFFFF] px-6 text-sm font-medium text-[#080808] transition-colors hover:bg-[#F2F2EF]"
              >
                Launch Console
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/preview"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#FFFFFF]/35 px-6 text-sm font-medium text-[#FFFFFF] transition-colors hover:border-[#FFFFFF] hover:bg-[#FFFFFF]/10"
              >
                Inspect Dashboard Shell
              </Link>
            </div>
          </div>

          <div className="mt-8 flex flex-col items-start justify-between gap-4 text-xs text-[#B8B8B8] sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <AgentShieldMark variant="light" className="h-5 w-5 shrink-0" />
              <span>AgentShield · AI Agent Security &amp; Governance Platform (MVP Phase 01)</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <a href="#architecture" className="hover:text-[#FFFFFF]">
                Architecture
              </a>
              <a href="#actions" className="hover:text-[#FFFFFF]">
                Actions
              </a>
              <a href="#workflow" className="hover:text-[#FFFFFF]">
                Approval Flow
              </a>
              <Link to="/login" className="hover:text-[#FFFFFF]">
                Console Login
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
