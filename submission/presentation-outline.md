# AgentShield — Presentation Outline (15 Slides)

> **Project Title:** AgentShield — A Model-Agnostic Security and Governance Framework for Autonomous AI Agents Across Digital and Physical Environments  
> **Visual Theme:** AgentShield Hybrid Monochrome Console (`#080808` Obsidian, `#171717` Carbon, `#303030` Graphite, `#737373` Steel, `#F2F2EF` Ivory, `#FFFFFF` White; functional semantic accents `#22C55E` ALLOW, `#EAB308` HUMAN_APPROVAL, `#EF4444` BLOCK)  
> **Typography Direction:** `Space Grotesk` headings, `Inter` body text, `JetBrains Mono` technical IDs, hashes, and JSON payloads.  
> **Scope Disclosure:** All slides explicitly separate **Implemented & Verified** workspace components (`Codex Phase 48.1`) from **In-Progress** (`Phase 48.2` local MCP adapter) and **Target / Proposed** components (Developer 2 Spring Boot/PostgreSQL backend, ESP32/MQTT hardware & proposed offline fire-safety design requirement).

---

## Slide 1 — Title Slide & Visual Identity

- **Layout:** Obsidian (`#080808`) full-bleed dark slide with subtle monochrome contour wave graphic and centered metallic sphere motif (`Space Grotesk` bold display type).
- **Slide Content:**
  - **Title:** AgentShield
  - **Subtitle:** A Model-Agnostic Security and Governance Framework for Autonomous AI Agents Across Digital and Physical Environments
  - **Tagline:** *Intelligence. Under control.*
  - **Track / Roles:** Final-Year Engineering Project — Developer 1 (React Frontend, Python CLI Agent, Documentation & Submission Design) & Developer 2 (Target Spring Boot / PostgreSQL Backend)
  - **Status Pill:** `Contract v0.2.1 (13 Endpoints)` · `Phase 48.1: 65/65 Tests + 36/36 Chromium` · `Phase 48.2 MCP & Hardware Pending`
- **Suggested Diagram:** Hero metallic sphere & contour motif (`submission/architecture.svg` simplified header graphic).
- **Speaker Notes:**
  Welcome to AgentShield. Modern AI assistants are moving beyond answering questions—they can trigger database reads, bulk emails, file deletions, and physical IoT relays. AgentShield acts as an independent security and governance gateway between autonomous AI agents or LLM clients and real digital or physical resources. Everything runs under a zero-trust rule: the AI model proposes an intent, never executes directly.

---

## Slide 2 — Problem Statement

- **Layout:** Carbon (`#171717`) cards on Obsidian canvas, left text column + right 3-risk callout stack with red/amber indicators.
- **Slide Content:**
  - **Core Problem:** Autonomous AI agents and tool-enabled LLM clients lack an external, deterministic governance boundary before invoking side-effecting operations.
  - **Failure Vector 1 — Prompt Injection & Over-Privileged Tools:** Untrusted text inside emails, files, or web pages can steer an agent to invoke destructive tools (`DELETE_FILE`, `SEND_BULK_EMAIL`, `CHANGE_SECURITY_SETTING`).
  - **Failure Vector 2 — Self-Reported Risk & Identity Spoofing:** Letting an agent supply its own `agentId`, `riskScore`, or `decision` breaks security invariants immediately.
  - **Failure Vector 3 — Physical Safety Coupling:** Connecting smart appliances directly to cloud AI or internet-dependent workflows risks unsafe states or losing critical fire safety during outages.
- **Suggested Diagram:** Attack-vs-Governed contrast strip (Direct Tool Call vs Mediated Gateway).
- **Speaker Notes:**
  If an agent has raw tool credentials, a single poisoned prompt or hallucination can wipe archives, spam customers, or toggle security controls. Worse, if safety logic runs *inside* the agent prompt, the same prompt injection can bypass it. AgentShield isolates identity, risk scoring, policy evaluation, human approval, and execution outside the AI model.

---

## Slide 3 — Project Objectives

- **Layout:** Ivory (`#F2F2EF`) content slide with 6 numbered Graphite-bordered cards in a 2×3 grid.
- **Slide Content:**
  1. **Model-Agnostic Mediation:** Govern any AI client—Python CLI agents, ChatGPT Plus via MCP, or Claude Free via MCP—through one shared governance gateway.
  2. **Non-Spoofable Identity & Strict Schemas:** Derive `agentId` strictly from `X-API-Key` credentials and validate per-action parameters against OpenAPI v0.2.1 (`additionalProperties: false`).
  3. **Deterministic Decision Engine:** Evaluate permissions, policy precedence (`BLOCK` > `HUMAN_APPROVAL` > `ALLOW`), and backend-derived risk scores before any side effect occurs.
  4. **Human-in-the-Loop Approval:** Route sensitive actions (`HUMAN_APPROVAL`) through a time-bounded (`15 min`) Approval Center (`ADMIN` / `APPROVER` RBAC).
  5. **Tamper-Evident Execution & Audit:** Bind `requestHash` (RFC 8785 + SHA-256) and transition states atomically so approved intents execute at most once.
  6. **Governed Physical Control & Proposed Offline Safety:** Apply the same governance model to proposed ESP32/MQTT appliances while specifying offline fire safety as an independent hardware design requirement.
- **Suggested Diagram:** Objective-to-Module checklist matrix.
- **Speaker Notes:**
  Our six engineering objectives cover both digital enterprise workflows and physical IoT governance. Every design decision—from rejecting extra JSON keys to expiring pending approvals after 15 minutes—traces back to these objectives.

---

## Slide 4 — Existing System Limitations

- **Layout:** Clean Ivory comparison table (`Steel` borders, bold headers).
- **Slide Content:**
  - **Standard Agent Toolkits (Direct API Access):** Tools execute immediately when the LLM emits a tool call; no centralized human approval queue or single-use execution token.
  - **Prompt-Only Guardrails:** Advisory instructions inside system prompts are probabilistic and fail under indirect prompt injection.
  - **Client-Side Security UIs:** Storing agent API keys or calculating risk in the browser exposes credentials and allows tampering.
  - **Vendor-Locked Governance:** Rules written solely for one LLM vendor do not carry over across Python agents, ChatGPT, and Claude.
  - **Cloud-Coupled Smart Hardware:** IoT automation tied solely to cloud AI fails if Wi-Fi drops or AI latencies spike, creating unacceptable fire-safety risks.
- **Suggested Diagram:** Comparison table: *Existing Ad-Hoc Agent Setups* vs *AgentShield Architecture*.
- **Speaker Notes:**
  Existing agent setups typically trust the agent runtime too much: guardrails sit inside the prompt, credentials live near the client, and approvals are ad-hoc console prompts rather than server-enforced state machines. AgentShield replaces probabilistic self-restraint with an external HTTP governance contract.

---

## Slide 5 — Proposed System Overview

- **Layout:** Split Carbon/Ivory hybrid slide highlighting three core principles and the six canonical actions.
- **Slide Content:**
  - **Design Principle:** *Propose → Evaluate → (Approve) → Execute Once → Audit*.
  - **Six Canonical Action-to-Resource Mappings (OpenAPI v0.2.1):**
    - `READ_CUSTOMERS` → `customers-db` (Sensitive, `ALLOW`, Risk `65`)
    - `UPDATE_REPORT` → `quarterly-report` (Medium, `ALLOW`, Risk `35`)
    - `DRAFT_EMAIL` → `mail-drafts` (Low, `ALLOW`, Risk `5`)
    - `SEND_BULK_EMAIL` → `bulk-mailer` (High, `HUMAN_APPROVAL`, Risk `75`)
    - `DELETE_FILE` → `archive-files` (Critical, `HUMAN_APPROVAL`, Risk `90`)
    - `CHANGE_SECURITY_SETTING` → `security-config` (Critical, Mandatory `BLOCK`, Risk `null`)
  - **Clear Environment Separation:** React frontend handles human governance (JWT in memory only, no browser agent keys); agents call proposal/execution endpoints separately.
- **Suggested Diagram:** Canonical Action Risk & Decision Strip (Green / Amber / Red indicators).
- **Speaker Notes:**
  Notice our six canonical scenarios span every governance outcome: low- and medium-risk actions auto-allow, high-risk bulk mailing and file deletion pause for human sign-off, and attempting to change security settings is unconditionally blocked before risk scoring even runs.

---

## Slide 6 — System Architecture (Digital & Physical Boundary)

- **Layout:** White diagram frame on Ivory canvas displaying `submission/architecture.svg` cleanly scaled.
- **Slide Content:**
  - **Clients Layer:** Python CLI Demo Agent (**Implemented**), React 19 Operator Console (**Implemented**), ChatGPT Plus & Claude Free MCP Connectors (**Target / Codex In Progress**).
  - **Authentication Boundary Separation:**
    - External MCP OAuth / Connector Token ↔ MCP Adapter (**In Progress / Proposed**)
    - Internal Agent `X-API-Key` (SHA-256 digested in mock) ↔ Governance Gateway (`mock-server` Fastify **Implemented**; Spring Boot `backend/` **Pending Developer 2**)
    - Human Operator Bearer JWT (HS256 / memory-only in React) ↔ Admin / Approver APIs (**Implemented**)
  - **Execution & Audit:** Sandbox tools (`6` canonical `effectType`s **Implemented**) and target ESP32/MQTT appliance bridge (**Proposed**).
- **Suggested Diagram:** `submission/architecture.svg` (Complete System Architecture).
- **Speaker Notes:**
  Here is the end-to-end architecture. Pay special attention to the strict credential boundaries: the React browser holds only a short-lived human JWT in memory—never an agent API key. External AI platforms like ChatGPT and Claude connect to the MCP Adapter using external MCP OAuth or connector credentials, completely separate from internal `X-API-Key` credentials.

---

## Slide 7 — Governance Workflow & Decision Algorithm

- **Layout:** Diagram-led slide pairing `submission/governance-workflow.svg` on the left with the 8-step evaluation list on the right.
- **Slide Content:**
  - **Deterministic 8-Step Evaluation Order:**
    1. Authenticate agent via `X-API-Key` (must be `ACTIVE`).
    2. Canonicalize & validate `action` / `resourceId` mapping + strict `parameters`.
    3. Compute `requestHash` = SHA-256(RFC 8785 JSON).
    4. Check agent resource permission (`READ` / `WRITE` / `ADMIN` / `EXECUTE`); deny → `BLOCK` (`riskScore: null`).
    5. Evaluate `ACTIVE` policies sorted by ascending `priority`; mandatory `BLOCK` short-circuits (`riskScore: null`).
    6. Compute backend risk score (`0–100`): resource base + action delta + parameter modifier.
    7. Decide: `HUMAN_APPROVAL` (if policy requires or risk ≥ `70` -> `PENDING` + `15 min` deadline) or `ALLOW` -> `ALLOWED`.
    8. Persist redacted proposal + append-only audit event; return `BLOCKED` (HTTP 403), `ALLOWED` (201), or `PENDING` (202).
  - **Trusted Execution:** `POST /api/executions` takes `{ "requestId": "..." }` only, re-validates expiry & policies, and atomically claims `EXECUTING` -> `EXECUTED` / `FAILED`.
- **Suggested Diagram:** `submission/governance-workflow.svg`.
- **Speaker Notes:**
  One key architectural detail is how we distinguish `riskScore: null` from zero: when a request is rejected by a missing permission or mandatory `BLOCK` policy (like `CHANGE_SECURITY_SETTING`), the engine stops immediately and leaves `riskScore` as `null` ("Not evaluated") rather than inventing a zero. And when executing an approved request, the agent submits only `requestId`—it cannot swap parameters at execution time.

---

## Slide 8 — Universal MCP Integration (ChatGPT Plus & Claude Free)

- **Layout:** Two side-by-side platform cards (Carbon surface) connected via an architectural MCP Adapter bridge strip.
- **Slide Content:**
  - **Why MCP (Model Context Protocol):** Enables real-world conversational AI hosts to call governed enterprise and physical tools without modifying the core AgentShield API contract (`13` endpoints unchanged).
  - **Verified Account Readiness:**
    - **ChatGPT Plus:** Custom MCP configuration form, `Server URL` and `Tunnel` options, and authentication options (`OAuth`, `No authentication`, `OAuth or no authentication`) confirmed visible in UI.
    - **Claude Free:** Custom connector URL configuration form confirmed visible in UI.
    - **Preferred Remote Auth:** **Mandatory OAuth** (never unauthenticated remote exposure).
  - **Security Isolation:** MCP Adapter translates MCP tool calls into internal `POST /api/requests`, polls `GET /api/requests/{id}`, and calls `POST /api/executions`—keeping external MCP OAuth tokens decoupled from internal `X-API-Key`.
  - **Honest Status:** **Phase 48.2** local MCP implementation is in progress (Codex track); remote installation, OAuth exchange, tunnel eligibility, tool invocation, and **Live voice compatibility** remain **pending / unverified**.
- **Suggested Diagram:** Mermaid / vector MCP Connectivity flow from `submission/architecture.md` View 3.
- **Speaker Notes:**
  A major goal for submission is proving AgentShield is truly model-agnostic—not limited to our own Python CLI script. Both our ChatGPT Plus and Claude Free accounts expose custom remote MCP server configuration forms. Crucially, the MCP Adapter holds its own server-side identity rather than sharing internal `X-API-Key` credentials directly with third-party chat clients. As of this report, end-to-end live MCP verification is still underway and is explicitly marked unverified until Codex completes testing.

---

## Slide 9 — Personal Data Protection & Credential Security

- **Layout:** Ivory canvas with 4 Carbon security control blocks and JSON redaction preview.
- **Slide Content:**
  - **Secret Hashing:** Human passwords use **Argon2id** (`timingSafeEqual`); high-entropy agent API keys (`randomBytes(32)` `base64url`) are stored as **SHA-256** digests at rest. One-time key reveal returns `Cache-Control: no-store` and clears browser state on close/logout.
  - **Zero Persistent Browser Tokens:** Admin/Approver JWT stays strictly in React memory (`null` in `localStorage` and `sessionStorage`); page reload intentionally requires fresh login.
  - **Parameter Redaction & Sanitization:** Responses store/return redacted parameters (`[REDACTED]` for fields like email `to` or `subject`)—never exposing sensitive targets in audit logs or UI tables.
  - **Request Integrity:** Canonical JSON (`RFC 8785`) hashed with SHA-256 locks the exact approved payload (`parameters`) against execution-time tampering.
- **Suggested Diagram:** Side-by-side Raw Proposal vs Redacted Response (`[REDACTED]`) & Hash Box.
- **Speaker Notes:**
  Because governance dashboards and audit logs are viewed by operators, AgentShield avoids leaking PII into logs or browser storage. Sensitive fields in `DRAFT_EMAIL` or `SEND_BULK_EMAIL` are stored redacted for operational views, agent keys are displayed exactly once at registration, and human JWTs never touch `localStorage`.

---

## Slide 10 — Physical Hardware Governance (ESP32, MQTT & Offline Fire Safety)

- **Layout:** Diagram slide showcasing `submission/hardware-architecture.svg` with clear **Proposed / Allowance-Scoped** badge.
- **Slide Content:**
  - **Primary Physical Objective:** Extend the exact same AgentShield governance states (`ALLOW`, `HUMAN_APPROVAL`, `BLOCK`) to physical electrical loads using an **ESP32 microcontroller** and **MQTT** messaging (**Proposed Hardware Target**).
  - **Planned Physical Governance Scenarios:**
    - **Authorized Lighting (`ALLOW`):** Low-risk lighting relay activates upon `EXECUTED` status.
    - **Restricted Appliance Control (`HUMAN_APPROVAL`):** High-load appliance pauses at `PENDING` until an `ADMIN` or `APPROVER` approves in the console.
    - **Safety Override Attempt (`BLOCK`):** Any agent attempt to disable safety thresholds or fire alarms is rejected unconditionally (`BLOCKED`).
  - **Proposed Independent Offline Fire Safety Design Requirement:** Hardware smoke/flame sensing → local microcontroller latch / relay cut-off + audible buzzer designed to operate autonomously without AI, cloud APIs, or Wi-Fi/internet (**proposed design requirement; not yet built or physically tested**).
- **Suggested Diagram:** `submission/hardware-architecture.svg`.
- **Speaker Notes:**
  Hardware is not an isolated side feature—it demonstrates why physical actuation needs human-in-the-loop governance. Even in our target design, however, life-safety cannot rely on network round-trips or an LLM. Therefore, the local fire-safety circuit runs independently offline so a dropped Wi-Fi link or frozen server never compromises hazard detection.

---

## Slide 11 — Security Mechanisms Summary

- **Layout:** Clean 5-row security architecture table on Ivory surface.
- **Slide Content:**
  - **Authentication Split:** `X-API-Key` (agents) vs HS256 Bearer JWT (humans) vs External OAuth/Bearer (target MCP edge) — cross-use strictly rejected (`401`/`403`).
  - **Authorization (RBAC):** `ADMIN` (full governance & agents) vs `APPROVER` (`/requests/pending` & `/approvals/{id}/decision` only).
  - **Replay & Concurrency Control:** Optimistic/atomic SQL update `WHERE status IN ('ALLOWED', 'APPROVED')` prevents double execution under concurrent calls; `409 Conflict` / `410 Gone` returned on races or expired approvals.
  - **Input & Payload Hardening:** Strict `ajv` / OpenAPI schema validation (`additionalProperties: false`), `16 KiB` body limit in Fastify mock, strict CORS allowlist.
  - **Audit & Non-Fallback Rule:** Append-only audit events (`audit_logs`) on every transition; frontend `VITE_API_MODE=live` never silently falls back to mock mode.
- **Suggested Diagram:** Security Layer Stack (Transport/Input → AuthN/AuthZ → Policy/Risk → Atomic Execution → Audit).
- **Speaker Notes:**
  Notice how security is layered across every module. Even our React client follows a strict non-fallback rule: if `live` mode is configured and the Spring Boot backend isn't reachable, the UI stops with an explicit error rather than silently switching to mock data.

---

## Slide 12 — Current Implementation Status

- **Layout:** Two-column status board (`Implemented & Verified` vs `In Progress / Target Unimplemented`).
- **Slide Content:**
  - **Implemented in Workspace (`feature/frontend-agent`):**
    - **Shared API Contract (`v0.2.1`):** OpenAPI 3.0.3 spec (`13` endpoints, `9` lifecycle states, `6` actions) linted with `@redocly/cli@2.89.0` (`0` errors, `3` warnings).
    - **React 19 Hybrid Monochrome Frontend (`frontend/`):** Public landing page, split login, `7` authenticated console modules (Overview, Agents, Requests, Approvals, Audit, Read-Only Policies, Educational Playground).
    - **Fastify Mock Governance Server (`mock-server/`):** Fastify `5.12.8` + SQLite (`node:sqlite`), Argon2id password hashing + SHA-256 agent keys, RFC 8785 SHA-256 request hashes, all `13` endpoints.
    - **Python CLI Agent (`agent/`):** Zero-dependency Python 3.10+ client (`scenario_demo.py`) supporting `list`, `run`, `all`, `status`, `resume`.
  - **In Progress / Unavailable in Checkout:**
    - **Phase 48.2 Local MCP & Security Tests:** Under Codex development; remote MCP installation, OAuth exchange, tunnel eligibility, tool invocation, and Live voice compatibility remain **pending**.
    - **Spring Boot & PostgreSQL (`backend/`):** Reserved for Developer 2; contains placeholders only in this checkout (`unpublished progress unverified`).
    - **ESP32/MQTT Hardware:** Design and architectural wiring documented; physical build and offline fire-safety circuit remain proposed design requirements pending procurement.
- **Suggested Diagram:** Component Readiness Matrix (Green = Implemented in Workspace, Amber = In Progress, Gray = Proposed / Pending Dev 2).
- **Speaker Notes:**
  Integrity in engineering reporting matters: we have a complete working governance slice across React, Fastify/SQLite, and Python CLI, while clearly marking Spring Boot, live ChatGPT/Claude MCP execution, and physical ESP32 wiring as pending/in-progress until verified.

---

## Slide 13 — Testing Evidence & Verification

- **Layout:** Carbon metrics header bar + structured Ivory verification table.
- **Slide Content:**
  - **Codex Phase 48.1 Automated Regression (`65/65` passed):**
    - Mock server: `33/33` passed · Python unit tests: `20/20` passed · Frontend security tests: `11/11` passed · Isolated HTTP integration (`6` canonical scenarios): `1/1` passed.
  - **Browser & Static Verification (Reported Separately from Automated Count):**
    - Chromium browser assertions: `36/36` passed · Independent redirect protection verification: passed · Frontend production build (`passed`, bundle warning `515.94 kB`) · Frontend lint (`passed`).
  - **OpenAPI Spec Validation:** `@redocly/cli@2.89.0` → **0 errors**, 3 non-blocking warnings.
  - **Explicitly Pending / `[PENDING]` Checks:**
    - Phase `48.2` local MCP & security tests — `[PENDING]`
    - Remote ChatGPT Plus & Claude Free MCP (install, OAuth, tunnel, tools, Live voice) — `[PENDING]`
    - Spring Boot contract parity & ESP32 hardware bench tests — `[PENDING]`
- **Suggested Diagram:** Test Coverage Summary Bar (Historical Verified vs Pending Integration/Regression).
- **Speaker Notes:**
  All automated unit/mock tests we cite come directly from executed logs—33 mock server tests, 20 Python unit tests across two Python versions, and clean Vite production builds. Any tests Codex or our final rehearsal haven't completed yet are clearly labeled `[PENDING]`.

---

## Slide 14 — Deployment Architecture & Zero-Software Budget

- **Layout:** Left `submission/deployment-architecture.svg` preview + Right cost breakdown table.
- **Slide Content:**
  - **Local & Hybrid Deployment:** Loopback `127.0.0.1` services (`Vite :5173`, `Fastify :8081` or future `Spring Boot :8080`, `Python CLI`) connected out via TLS/HTTPS tunnel solely for external ChatGPT/Claude MCP calls (**Proposed**).
  - **Future Container Packaging:** Planned Docker Compose setup for Spring Boot + PostgreSQL (`agentshield_app` least-privilege DB role) + MCP Adapter without changing API contracts.
  - **Budget Summary:**
    - **Software & Cloud Hosting:** **₹0** (all open-source stack; existing ChatGPT Plus & Claude Free accounts; zero domain purchase required).
    - **Hardware Allowance (Target):** **₹1,200–₹2,500** indicative budget for ESP32 board, relay module, gas/smoke sensor, buzzer, jumper wires, and USB power (subject to local availability).
- **Suggested Diagram:** `submission/deployment-architecture.svg`.
- **Speaker Notes:**
  Because we use open-source runtimes—React, Fastify, SQLite, Python standard library, and target PostgreSQL/Spring Boot—and run local loopback plus an HTTPS tunnel for remote MCP trials, our additional software and hosting expenditure is zero rupees. Even with physical ESP32 hardware added, total prototype allowance stays inside ₹1,200 to ₹2,500.

---

## Slide 15 — Limitations, Future Scope & Conclusion

- **Layout:** Split Carbon/Ivory closing slide matching Slide 1's metallic sphere accent.
- **Slide Content:**
  - **Key Current Limitations:** Spring Boot (`backend/`) unpublished by Developer 2 in this checkout; Fastify mock uses loopback HTTP without rate limiting; ChatGPT/Claude MCP execution unverified; `ADMIN` sees redacted payloads but free-text `reason`/`comment` requires operator discipline; hardware build pending.
  - **Future Scope:** Complete Developer 2 Spring Boot + PostgreSQL backend (`FLYWAY` migrations + TLS); verify live ChatGPT Plus & Claude Free MCP execution + dedicated `AI Integrations` UI tab; assemble physical ESP32/MQTT demo rig; Docker deployment + immutable external audit sink.
  - **Conclusion:** AgentShield demonstrates a contract-first, model-agnostic governance pattern—proving autonomous AI actions can be intercepted, risk-scored, human-approved, executed once, and audited consistently across digital and physical domains.
- **Suggested Diagram:** Phase Roadmap Flow (`Contract & Mock ✓` → `UI & CLI ✓` → `MCP & Security Verification [In Progress]` → `Spring Boot + ESP32 [Target]`).
- **Speaker Notes:**
  To conclude: autonomous AI needs the same rigor we apply to zero-trust networking and payment gateways. By separating intent proposal from trusted evaluation, human approval, and single-use execution, AgentShield turns unpredictable agent calls into accountable, auditable operations. Thank you—we are ready for your questions and live demonstration.
