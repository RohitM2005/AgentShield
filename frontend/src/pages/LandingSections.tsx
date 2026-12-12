import type { ReactNode } from 'react';
import {
  Activity, ArrowDown, ArrowDownUp, Bot, ClipboardCheck, Database, Fingerprint,
  Gauge, KeyRound, LockKeyhole, Monitor, Network, Play, Power, RotateCcw, Server, ShieldCheck,
} from 'lucide-react';
import { VortexPreviewCard } from '../components/artwork/VortexPreviewCard';
import { DecisionBadge } from '../components/ui/Badge';
import type { Decision } from '../types/api';

const capabilities = [
  { name: 'Individual agent identities', description: 'Trace each request to its registered agent.', icon: Fingerprint },
  { name: 'Secure authentication', description: 'Use agent API keys at the gateway and scoped OAuth for remote MCP.', icon: KeyRound },
  { name: 'Agent-specific permissions', description: 'Grant exact action and resource pairs to each agent.', icon: LockKeyhole },
  { name: 'Risk scoring', description: 'Score eligible requests against server-side risk factors.', icon: Gauge },
  { name: 'Security policy enforcement', description: 'Apply blocking or approval rules before an effect can run.', icon: ShieldCheck },
  { name: 'Human approval and rejection', description: 'Let authorized reviewers decide on a specific pending request.', icon: ClipboardCheck },
  { name: 'Controlled execution', description: 'Run stored, allowlisted actions through the trusted gateway.', icon: Play },
  { name: 'Replay protection', description: 'Claim execution atomically so the same request cannot run twice.', icon: RotateCcw },
  { name: 'Persistent audit records', description: 'Keep redacted decision and execution events in PostgreSQL.', icon: Database },
  { name: 'Agent enable and disable controls', description: 'Let administrators deactivate or restore an agent’s access.', icon: Power },
];

const challenges = [
  ['Unauthorized AI actions', 'An agent may propose an operation outside the intent of the original task.'],
  ['Excessive permissions', 'Broad credentials give an agent access beyond the resources its role requires.'],
  ['Sensitive data exposure', 'Even a routine read can reveal customer, employee, or research information.'],
  ['Unapproved operations', 'A bulk send or file deletion can have consequences that warrant a human decision.'],
  ['Limited accountability', 'Without a record of the request and decision, teams struggle to reconstruct what happened.'],
];

const decisions: { decision: Decision; title: string; description: string }[] = [
  { decision: 'ALLOW', title: 'Eligible for execution', description: 'The owning agent can request execution. The gateway rechecks authorization and claims the stored action once.' },
  { decision: 'HUMAN_APPROVAL', title: 'Pause for a reviewer', description: 'Approval makes the exact request eligible for execution. Rejection or expiry ends the path without an effect.' },
  { decision: 'BLOCK', title: 'Stop at the gateway', description: 'A disabled agent, missing permission, or deny policy stops the action. The decision is recorded.' },
];

const useCases = [
  ['Finance', 'Route proposed changes to a sensitive report through an authorized reviewer.'],
  ['Healthcare', 'Scope a support agent to approved reads of synthetic or de-identified records.'],
  ['Enterprise IT', 'Hold a proposed archive deletion for review and block disallowed security changes.'],
  ['Customer support', 'Permit an agent to draft a response and reserve bulk outreach for approval.'],
  ['Research', 'Limit a research assistant to a designated dataset and record its access decisions.'],
  ['Business automation', 'Give a reporting agent permission to update a specific report and track each outcome.'],
];

const integrations = [
  ['ChatGPT', 'Connects through the authenticated MCP adapter. The operator maps to an individual gateway agent identity.'],
  ['Claude', 'The MCP adapter supports a separately revocable Claude identity. Availability depends on deployment configuration.'],
  ['Python and custom agents', 'The Python agent integrates over the REST API using its own key. Custom clients can use the same REST contract or an authorized MCP connection.'],
];

const principles = [
  ['Least privilege', 'Grant each agent only the actions and resources its task requires.'],
  ['Default-deny permissions', 'Missing permission and blocking policies stop a request regardless of its risk score.'],
  ['Human oversight', 'Reviewers approve or reject the exact stored request within its approval window.'],
  ['Fail-closed execution', 'The gateway rechecks identity, authorization, integrity, and expiry before an eligible action runs.'],
  ['Audit accountability', 'Persistent, redacted records tie governed requests and outcomes to the responsible actors.'],
];

const stack = [
  ['React', 'Management dashboard'],
  ['TypeScript', 'Frontend types and interfaces'],
  ['Java', 'Governance services'],
  ['Spring Boot', 'REST API and policy engine'],
  ['PostgreSQL', 'Requests, decisions, and audit records'],
  ['Python', 'Agent and MCP adapter'],
  ['MCP', 'Model Context Protocol integration'],
];

function SectionHeading({ id, label, title, children }: { id: string; label: string; title: string; children?: ReactNode }) {
  return (
    <div className="max-w-2xl">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-steel-aa">{label}</p>
      <h2 id={id} className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="mt-3 text-sm leading-relaxed text-steel-aa sm:text-base">{children}</p>}
    </div>
  );
}

export function PlatformOverview() {
  return (
    <>
      <section id="about" aria-labelledby="about-heading" className="border-b border-mist bg-ivory">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-3 lg:gap-12 lg:px-8 lg:py-20">
          <div className="lg:col-span-2">
            <SectionHeading id="about-heading" label="About AgentShield" title="Govern AI actions before they run">
              AgentShield is a governance gateway for autonomous AI agents. Agents can read data, update records, and trigger workflows. Each of those capabilities needs an explicit access decision when an agent proposes to use it.
            </SectionHeading>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-steel-aa sm:text-base">
              Organizations can scope access to sensitive resources, enforce agent permissions, route high-risk actions to reviewers, and trace each governed decision and outcome. These controls apply to actions submitted through AgentShield’s integrations.
            </p>
          </div>
          <VortexPreviewCard />
        </div>
      </section>

      <section id="challenges" aria-labelledby="challenges-heading" className="border-b border-mist bg-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[2fr_3fr] lg:gap-16 lg:px-8">
          <SectionHeading id="challenges-heading" label="Enterprise challenges" title="Where autonomous actions create risk">
            Enterprise teams need an enforceable boundary around the systems and data an agent can reach.
          </SectionHeading>
          <dl className="divide-y divide-mist border-y border-mist">
            {challenges.map(([title, description]) => (
              <div key={title} className="grid gap-1 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
                <dt className="font-display text-base font-semibold">{title}</dt>
                <dd className="text-sm leading-relaxed text-steel-aa">{description}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="capabilities" aria-labelledby="capabilities-heading" className="border-b border-mist bg-ivory">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
          <SectionHeading id="capabilities-heading" label="Platform capabilities" title="Controls for the full request lifecycle" />
          <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {capabilities.map(({ name, description, icon: Icon }) => (
              <li key={name} className="min-w-0 rounded-xl border border-mist bg-white p-4 sm:p-5">
                <Icon className="mb-3 size-5" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold">{name}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-steel-aa">{description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

export function GovernanceWorkflow() {
  return (
    <section id="workflow" aria-labelledby="workflow-heading" className="border-b border-mist bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <SectionHeading id="workflow-heading" label="How it works" title="One request, three possible decisions">
          Follow an illustrative action proposal from authentication to its recorded outcome.
        </SectionHeading>
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Authenticate', 'Verify the submitting agent’s identity.'],
            ['Validate permissions', 'Check agent status and the requested action and resource.'],
            ['Assess risk', 'Evaluate eligible requests using trusted resource context and risk factors.'],
            ['Decide', 'Apply policy and risk rules. A deny rule takes precedence.'],
          ].map(([title, description], index) => (
            <li key={title} className="rounded-xl border border-mist bg-ivory p-4">
              <span className="font-mono text-xs text-steel-aa">{String(index + 1).padStart(2, '0')}</span>
              <h3 className="mt-2 font-display text-base font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-steel-aa">{description}</p>
            </li>
          ))}
        </ol>
        <ArrowDown className="mx-auto my-3 size-5 text-steel-aa" aria-hidden="true" />
        <ul className="grid gap-3 md:grid-cols-3">
          {decisions.map(({ decision, title, description }) => (
            <li key={decision} className="rounded-xl border border-mist p-5">
              <DecisionBadge decision={decision} />
              <h3 className="mt-3 font-display text-lg font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-steel-aa">{description}</p>
            </li>
          ))}
        </ul>
        <ArrowDown className="mx-auto my-3 size-5 text-steel-aa" aria-hidden="true" />
        <div className="flex items-start gap-3 rounded-xl bg-carbon p-5 text-white">
          <ClipboardCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="font-display text-lg font-semibold">Record the outcome</h3>
            <p className="mt-1 text-sm leading-relaxed text-silver">Persist the decision, any human review, and the outcome of any execution attempt.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ArchitectureDiagram() {
  return (
    <>
      <SectionHeading id="architecture-heading" label="System architecture" title="A gateway between agents and controlled actions">
        MCP and REST requests converge on one Spring Boot governance engine. Reviewers and administrators use the React dashboard.
      </SectionHeading>
      <figure aria-labelledby="architecture-caption" className="mt-8 rounded-xl border border-graphite bg-obsidian p-4 text-white sm:p-6">
        <figcaption id="architecture-caption" className="border-b border-graphite pb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-silver">
          AgentShield system connections
        </figcaption>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {[
            { source: 'ChatGPT and Claude', detail: 'Hosted AI clients', channel: 'MCP adapter', auth: 'Scoped OAuth → bound agent key', icon: Bot },
            { source: 'Python and custom agents', detail: 'Direct gateway clients', channel: 'REST API', auth: 'Agent API key', icon: Network },
            { source: 'React management dashboard', detail: 'Administrators and reviewers', channel: 'REST API', auth: 'Human sign-in and JWT', icon: Monitor },
          ].map(({ source, detail, channel, auth, icon: Icon }) => (
            <div key={source} className="flex min-w-0 flex-col rounded-lg border border-graphite bg-carbon">
              <div className="flex flex-1 items-start gap-3 p-4">
                <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-base font-semibold">{source}</h3>
                  <p className="mt-1 text-xs text-silver">{detail}</p>
                </div>
              </div>
              <p className="grid gap-1 border-t border-graphite p-4 text-xs text-silver">
                <strong className="text-sm font-medium text-white">{channel}</strong>
                {auth}
              </p>
            </div>
          ))}
        </div>
        <ArrowDown className="mx-auto my-3 size-5 text-silver" aria-hidden="true" />
        <div className="rounded-lg border border-steel bg-carbon p-4 sm:p-5">
          <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
            <Server className="size-5 shrink-0" aria-hidden="true" /> Spring Boot governance engine
          </h3>
          <ul className="mt-4 grid gap-2 sm:grid-cols-3">
            {['Policy and risk evaluation', 'Human approval gate', 'Controlled execution'].map((label) => (
              <li key={label} className="rounded-md border border-graphite bg-obsidian p-3 text-sm">{label}</li>
            ))}
          </ul>
        </div>
        <ArrowDownUp className="mx-auto my-3 size-5 text-silver" aria-hidden="true" />
        <div className="flex items-start gap-3 rounded-lg border border-graphite bg-carbon p-4">
          <Database className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="font-display text-base font-semibold">PostgreSQL database</h3>
            <p className="mt-1 text-xs leading-relaxed text-silver">Agent identities, permissions, policies, request state, and persistent audit records.</p>
          </div>
        </div>
      </figure>
    </>
  );
}

export function EnterpriseSections() {
  return (
    <>
      <section id="use-cases" aria-labelledby="use-cases-heading" className="border-b border-mist bg-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
          <SectionHeading id="use-cases-heading" label="Enterprise use cases" title="Where governed actions can help">
            These scenarios illustrate how organizations could apply governance controls. The current demo uses synthetic actions and data.
          </SectionHeading>
          <ul className="mt-8 grid gap-px overflow-hidden rounded-xl border border-mist bg-mist sm:grid-cols-2 lg:grid-cols-3">
            {useCases.map(([title, description]) => (
              <li key={title} className="bg-white p-5 sm:p-6">
                <h3 className="font-display text-lg font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-steel-aa">{description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="integrations" aria-labelledby="integrations-heading" className="border-b border-mist bg-ivory">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <SectionHeading id="integrations-heading" label="AI integrations" title="Model-agnostic governance">
            The gateway evaluates structured action proposals using the registered agent’s identity and permissions. The same rules apply across supported clients.
          </SectionHeading>
          <div className="mt-8 grid gap-3 md:grid-cols-3">
            {integrations.map(([title, description]) => (
              <article key={title} className="rounded-xl border border-mist bg-white p-5">
                <h3 className="font-display text-lg font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-steel-aa">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="security" aria-labelledby="security-heading" className="border-b border-mist bg-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[2fr_3fr] lg:gap-16 lg:px-8 lg:py-20">
          <SectionHeading id="security-heading" label="Security principles" title="Verify access at each decision">
            The gateway runs allowlisted tools. Human approvals bind to a request ID and its stored SHA-256 hash.
          </SectionHeading>
          <ul className="divide-y divide-mist border-y border-mist">
            {principles.map(([title, description]) => (
              <li key={title} className="flex items-start gap-3 py-4">
                <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-base font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-steel-aa">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="technology" aria-labelledby="technology-heading" className="border-b border-mist bg-ivory">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-3 lg:px-8">
          <SectionHeading id="technology-heading" label="Technology stack" title="What powers AgentShield" />
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:col-span-2">
            {stack.map(([title, description]) => (
              <div key={title} className="border-t border-mist pt-3">
                <dt className="font-display text-base font-semibold">{title}</dt>
                <dd className="mt-1 text-sm text-steel-aa">{description}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="future" aria-labelledby="future-heading" className="border-b border-graphite bg-carbon text-white">
        <div className="mx-auto flex max-w-7xl items-start gap-4 px-4 py-10 sm:gap-6 sm:px-6 sm:py-14 lg:px-8">
          <Activity className="mt-1 size-6 shrink-0 text-silver" aria-hidden="true" />
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-silver">Future vision</p>
            <h2 id="future-heading" className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Physical and IoT governance</h2>
            <p className="mt-3 text-sm leading-relaxed text-silver">
              Planned work will explore applying the same proposal and approval model to device commands and physical operations. Device control and hardware approval are roadmap items.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
