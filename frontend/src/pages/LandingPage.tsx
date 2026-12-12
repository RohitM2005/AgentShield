import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Menu,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AgentShieldMark } from '../components/artwork/AgentShieldMark';
import { ContourWaves } from '../components/artwork/ContourWaves';
import { MetallicSphere } from '../components/artwork/MetallicSphere';
import { DecisionBadge } from '../components/ui/Badge';
import { JsonViewer } from '../components/ui/JsonViewer';
import { CANONICAL_ACTION_CATALOG } from '../types/api';
import { ArchitectureDiagram, EnterpriseSections, GovernanceWorkflow, PlatformOverview } from './LandingSections';

const PRIMARY_LINKS = [
  { href: '#architecture', label: 'Architecture' },
  { href: '#actions', label: 'Canonical Actions' },
  { href: '#workflow', label: 'Approval Flow' },
  { href: '#security', label: 'Security' },
];

const FOOTER_LINKS = [
  { href: '#about', label: 'About' },
  { href: '#challenges', label: 'Enterprise Challenges' },
  { href: '#capabilities', label: 'Capabilities' },
  ...PRIMARY_LINKS,
  { href: '#use-cases', label: 'Use Cases' },
  { href: '#integrations', label: 'Integrations' },
  { href: '#technology', label: 'Technology' },
  { href: '#future', label: 'Roadmap' },
];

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

export function LandingPage() {
  const contentRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState<string>('propose');
  const [selectedActionIdx, setSelectedActionIdx] = useState<number>(3);

  const activeStage =
    ARCHITECTURE_STAGES.find((stage) => stage.id === selectedStageId) ?? ARCHITECTURE_STAGES[0];
  const activeAction = CANONICAL_ACTION_CATALOG[selectedActionIdx] ?? CANONICAL_ACTION_CATALOG[0];

  useEffect(() => {
    const elements = contentRef.current?.querySelectorAll('.scroll-reveal');
    if (!elements) return;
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
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <div className="min-h-screen w-full bg-[#F2F2EF] text-[#080808]">
      <a href="#platform-content" className="sr-only z-50 rounded-md bg-white px-4 py-3 text-obsidian focus:not-sr-only focus:absolute focus:top-3 focus:left-3">
        Skip to platform content
      </a>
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

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 text-sm text-[#D9D9D6] lg:flex">
            {PRIMARY_LINKS.map(({ href, label }) => (
              <a key={href} href={href} className="transition-colors hover:text-[#FFFFFF]">{label}</a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 lg:flex">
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
            ref={menuButtonRef}
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="landing-mobile-nav"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#FFFFFF]/30 text-[#FFFFFF] lg:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </header>

        <div
          id="landing-mobile-nav"
          className={`${mobileMenuOpen ? 'relative' : 'hidden'} z-20 border-y border-[#303030] bg-[#171717] px-4 py-4 sm:px-6 lg:hidden`}
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1 text-sm text-[#FFFFFF]">
            {PRIMARY_LINKS.map((link) => (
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
                desc: 'Connected agents submit structured actions under their own identities.',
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
                desc: 'Requests requiring approval wait for an authorized reviewer.',
                href: '#workflow',
                cta: 'Approval rules',
              },
              {
                label: 'Gateway Executes',
                desc: 'The gateway rechecks access and runs eligible synthetic actions once.',
                href: '#security',
                cta: 'Security principles',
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

      <main id="platform-content" ref={contentRef} tabIndex={-1}>
        <PlatformOverview />
        <GovernanceWorkflow />

        <section id="architecture" aria-labelledby="architecture-heading" className="border-b border-mist bg-ivory py-12 sm:py-16 lg:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <ArchitectureDiagram />
            <div className="mt-10 max-w-2xl sm:mt-14">
              <h3 className="font-display text-2xl font-semibold tracking-tight">Inspect the enforcement stages</h3>
              <p className="mt-2 text-sm leading-relaxed text-steel-aa">
                Select a stage to see its responsibilities and an illustrative request or response.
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

        <EnterpriseSections />
      </main>

      {/* Final CTA & Footer */}
      <footer className="dark-surface bg-[#080808] text-[#FFFFFF]">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 border-b border-[#303030] pb-10 md:flex-row md:items-center md:pb-12">
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Open the AgentShield console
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

          <div className="mt-8 grid gap-6 text-xs text-[#B8B8B8] md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex items-center gap-2.5">
              <AgentShieldMark variant="light" className="h-5 w-5 shrink-0" />
              <span>AgentShield · AI agent security and governance</span>
            </div>
            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-3">
              {FOOTER_LINKS.map(({ href, label }) => (
                <a key={href} href={href} className="hover:text-white">{label}</a>
              ))}
              <Link to="/login" className="hover:text-white">Console Login</Link>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
