# AgentShield — 30 Technical Viva Questions & Verified Answers

> **Guidance:** Answers below strictly reflect verified implementation details in `docs/openapi.yaml` (`v0.2.1`), `mock-server/` (`Fastify 5.12.8`), `frontend/` (`React 19`), `agent/` (`Python 3.10+`), and the documented target architecture (`backend/`, MCP, ESP32/MQTT). Never claim unimplemented components are live.

---

### 1. What is AgentShield in one crisp sentence?
**Answer:** AgentShield is a model-agnostic security and governance gateway that intercepts proposed AI actions, authenticates the agent server-side, evaluates permissions, policies, and risk deterministically, enforces time-bounded human approval for sensitive operations, executes approved actions at most once, and records an append-only audit trail.

### 2. Why shouldn't safety guardrails live inside the AI agent's system prompt?
**Answer:** Prompt instructions are probabilistic and reside inside the same reasoning context as untrusted external data (emails, web pages, documents). Prompt injection can override prompt-level rules. AgentShield puts enforcement outside the model in an external HTTP gateway with deterministic schemas, RBAC, and atomic database state transitions.

### 3. Why does AgentShield use a separate governance gateway instead of letting the LLM call resources directly?
**Answer:** Direct tool access gives the LLM raw credentials and immediate side-effect power. By splitting execution into *Propose* (`POST /api/requests`), optional *Approve* (`POST /api/approvals/{requestId}/decision`), and *Execute* (`POST /api/executions` accepting only `requestId`), the resource stays protected even if the model hallucinates or attempts parameter substitution.

### 4. What framework powers the development mock server, and why?
**Answer:** The development mock server (`mock-server/`) uses **Fastify 5.12.8** (paired with `@fastify/cors`, `ajv`, `canonicalize`, `jose`, `yaml`, and Node's built-in `node:sqlite`), **not Express**. Fastify provides structured schema hooks, fast request handling, explicit `bodyLimit` (`16 KiB`), and low-overhead local execution matching all 13 OpenAPI `v0.2.1` endpoints.

### 5. What is the status of the Spring Boot + PostgreSQL backend (`backend/`)?
**Answer:** In the current repository checkout, `backend/` is reserved for Developer 2 and contains only `README.md` and `.env.example`. Developer 2's unpublished progress and formal contract sign-off remain pending/unverified. Our React frontend and Python CLI integrate seamlessly with the contract-compatible Fastify mock server (`:8081`) and are configured to switch via `VITE_API_BASE_URL` / `AGENTSHIELD_BASE_URL` without automatic fallback.

### 6. Why did you create an OpenAPI 3.0.3 contract (`docs/openapi.yaml`) before building the apps?
**Answer:** Two developers work in parallel (`frontend/` + `agent/` vs `backend/`). Locking schemas, enums, error formats, and security boundaries in OpenAPI `v0.2.1`—validated with `@redocly/cli@2.89.0` (`0` errors, `3` warnings)—allowed frontend and Python agent development to run independently against the contract-compatible mock server.

### 7. What happens if an agent sends `agentId`, `riskScore`, or `decision` in `POST /api/requests`?
**Answer:** The request is rejected with **HTTP 400**. Every request schema enforces `additionalProperties: false` and accepts only `{ action, resourceId, parameters, reason }`. Identity comes solely from `X-API-Key`; risk, permissions, and decisions are derived strictly server-side.

### 8. How does AgentShield validate action parameters strictly?
**Answer:** Each of the six canonical actions (`READ_CUSTOMERS`, `UPDATE_REPORT`, `DRAFT_EMAIL`, `SEND_BULK_EMAIL`, `DELETE_FILE`, `CHANGE_SECURITY_SETTING`) maps one-to-one to a single canonical `resourceId` (`customers-db`, `quarterly-report`, `mail-drafts`, `bulk-mailer`, `archive-files`, `security-config`) and uses a strict per-action JSON Schema (`ajv` in mock / Bean Validation planned in Spring Boot) that rejects mismatched mappings and unknown properties.

### 9. How are agent API keys authenticated and protected on creation?
**Answer:** When an `ADMIN` registers an agent via `POST /api/agents`, the mock server generates a cryptographically random 32-byte `base64url` key (`43` characters), stores only its **SHA-256** digest (while human passwords use **Argon2id** with `timingSafeEqual`), returns the plaintext key **only once** with `Cache-Control: no-store`, and renders it in a masked modal that clears React state on close, route change, or logout.

### 10. Why do newly registered agents fail with `BLOCKED` before provisioning?
**Answer:** Least-privilege security: newly created agents start with **zero resource permissions**. They must be explicitly provisioned (via `npm.cmd run provision-demo -- AGENT_UUID` in mock SQLite dev, or future backend seeding/provisioning) before `READ`/`WRITE`/`EXECUTE`/`ADMIN` permission checks pass.

### 11. Why does `CHANGE_SECURITY_SETTING` return `riskScore: null` instead of `0` or `100`?
**Answer:** In AgentShield's evaluation order, mandatory `BLOCK` policies (and missing-permission blocks) short-circuit *before* risk scoring runs. Returning `0` would falsely imply "zero risk," and guessing `100` would violate the fact that scoring did not execute. Therefore, `riskScore` is `null`, displayed in the UI as `"Not evaluated"`, and excluded from `riskDistribution` counts (`low`/`medium`/`high`).

### 12. Explain how `requestHash` prevents parameter tampering between proposal and execution.
**Answer:** Upon receiving `POST /api/requests`, the server canonicalizes `{ action, resourceId, parameters }` using RFC 8785 (`canonicalize`) and stores its **SHA-256** digest (`requestHash`). Later, `POST /api/executions` accepts *only* `{ "requestId": "..." }`, fetches the persisted proposal row, verifies integrity, and executes the stored canonical payload—never client-supplied parameters.

### 13. How do you prevent duplicate execution if an agent retries `POST /api/executions` concurrently?
**Answer:** By atomic database state transitions. The server executes a conditional update (`WHERE id = ? AND status IN ('ALLOWED', 'APPROVED')`) transitioning the row directly to `EXECUTING`. Only one caller wins that state transition; a concurrent second call observes `EXECUTING` or `EXECUTED` and fails with **HTTP 409 Conflict**.

### 14. What happens if an approval sits idle past its 15-minute deadline?
**Answer:** The backend stores `approvalExpiresAt = createdAt + 15 minutes`. If an `ADMIN`/`APPROVER` or the agent hits the request after expiry, the server transitions the stale `PENDING` row to `EXPIRED` and returns **HTTP 410 Gone** on approval/execution attempts (or excludes it from pending queues). Client countdown timers are purely informational—backend time is authoritative.

### 15. Why are there 9 lifecycle statuses separate from 3 governance decisions?
**Answer:** `decision` (`ALLOW`, `BLOCK`, `HUMAN_APPROVAL`) captures the *policy verdict* made at proposal time and stays immutable. `status` tracks the *execution lifecycle* (`BLOCKED`, `ALLOWED`, `PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`, `EXECUTING`, `EXECUTED`, `FAILED`). For example, a `HUMAN_APPROVAL` decision can progress `PENDING` -> `APPROVED` -> `EXECUTING` -> `EXECUTED`, or `PENDING` -> `EXPIRED`.

### 16. How are human users (`ADMIN` and `APPROVER`) separated from agents in auth and RBAC?
**Answer:** Human operators authenticate with email + Argon2id-hashed password via `POST /api/auth/login` and receive an HS256 Bearer JWT. `ADMIN` can manage agents, requests, policies, audit logs, and approvals; `APPROVER` is strictly limited to `GET /api/requests/pending` and `POST /api/approvals/{id}/decision`. Agents cannot call human endpoints (`401`/`403`), and human JWTs cannot call `/api/requests` or `/api/executions`.

### 17. Why does refreshing the browser log out the user in the React frontend?
**Answer:** Security over convenience: the React app stores the Bearer JWT **exclusively in React memory**, never in `localStorage`, `sessionStorage`, or non-HttpOnly cookies. An XSS flaw or local disk inspector cannot scrape a persistent session token across sessions.

### 18. Why can't the React Agent Playground execute real agent actions?
**Answer:** Placing an `X-API-Key` inside browser code or allowing a human JWT to impersonate an AI agent violates our trust boundary. In the browser, Playground acts strictly as a read-only / educational simulator displaying canonical payloads and verified Python CLI handoff commands (`python scenario_demo.py run ...`).

### 19. How does `frontend/` enforce no live-to-mock fallback?
**Answer:** `frontend/src/lib/env.ts` binds explicit `VITE_API_MODE` (`mock` or `live`) and `VITE_API_BASE_URL` at startup. If configured for `live` (`127.0.0.1:8080/api`) and the server is down, the centralized Axios client returns a clean network/unavailable error rather than silently switching to `mock` (`8081`), avoiding deceptive demo states.

### 20. How does `mock-server` protect personal data inside email or operational requests?
**Answer:** When persisting proposals for operational retrieval (`GET /api/requests`, `/pending`, `/audit`), sensitive fields like recipient email `to` and `subject` are replaced with `[REDACTED]` in redacted response projections so operators inspect risk and governance context without leaking target PII across logs and tables.

### 21. Why does `GET /api/dashboard/stats` say categories are non-mutually-exclusive?
**Answer:** `allowed` and `blocked` count original governance `decision` verdicts, whereas `pending` and `executed` count *current* `status` values. For example, a `HUMAN_APPROVAL` request becomes `APPROVED` and later `EXECUTED`, so it increments `totalRequests` and `executed`, while not incrementing `allowed` or `blocked`. Summing those four counters does not equal `totalRequests`.

### 22. How will ChatGPT Plus and Claude Free connect to AgentShield via MCP without breaking security?
**Answer:** Through an **MCP Adapter** bridging JSON-RPC MCP tool calls (`tools/list`, `tools/call`) into AgentShield's existing `POST /api/requests`, polling `GET /api/requests/{id}`, and `POST /api/executions`. Crucially, **external MCP authentication (OAuth / connector token between ChatGPT/Claude and the MCP Adapter) stays strictly separate from internal `X-API-Key` credentials** stored only inside the adapter.

### 23. What is confirmed vs. pending right now regarding ChatGPT and Claude MCP?
**Answer:** We confirmed in UI that **ChatGPT Plus** exposes a custom MCP configuration form with `Server URL` and `Tunnel` options plus authentication choices (`OAuth`, `No authentication`, `OAuth or no authentication`), and **Claude Free** exposes a custom connector URL configuration form. Our **preferred remote authentication is mandatory OAuth**. **Phase 48.2** local MCP implementation is currently in progress, while actual remote installation, OAuth exchange, tunnel eligibility, tool invocation, and Live voice compatibility remain **pending / unverified**.

### 24. What does the Python CLI agent (`agent/scenario_demo.py`) use for dependencies and polling?
**Answer:** It uses **Python 3.10+ standard library modules only** (`urllib.request`, `json`, `time`, `os`)—zero external `pip` packages. It polls `GET /api/requests/{id}` every `2 seconds` up to `120 seconds` by default (`AGENT_POLL_TIMEOUT_SECONDS`). If the local script times out, it exits cleanly with a `resume REQUEST_UUID` command without expiring the server request (`15 min` server TTL).

### 25. Why is the hardware objective described as governed ESP32/MQTT appliance control rather than a physical approval button?
**Answer:** Putting an approve button on hardware solves the wrong problem—the human already has an audited Approval Center web app. The real engineering challenge is ensuring an AI agent controlling physical loads via **ESP32 + MQTT** passes through AgentShield governance first: low-risk lighting (`ALLOW`), restricted heavy loads (`HUMAN_APPROVAL`), and disabling safety systems (`BLOCK`).

### 26. How is independent fire safety designed to work if Wi-Fi drops or the AgentShield server crashes?
**Answer:** As a **proposed design requirement** (not yet physically built or tested), the fire-safety circuit (local smoke/flame sensor -> local hardware latch/relay cutoff + audible buzzer on dedicated DC supply) is designed to run autonomously offline without AI, MQTT, or internet connectivity, so a dropped Wi-Fi link or frozen server cannot block local hazard detection.

### 27. What known security/compliance limitations exist in the current Fastify mock server?
**Answer:** As documented in `M4-verification.md`: (1) `mock-server` runs over cleartext loopback HTTP (`127.0.0.1`) with no built-in rate limiter, relying on a future TLS/reverse-proxy edge for external access; (2) free-text `reason` and `comment` fields are retained verbatim, requiring operator discipline not to paste PII there; and (3) `mock-server` uses local `node:sqlite`, whereas production targets PostgreSQL (`agentshield_app` least-privilege user).

### 28. What distinguishes the mock `agentCode` from the illustrative OpenAPI example?
**Answer:** In `docs/openapi.yaml`, `AGENT001` appears as a short illustrative schema example. In `mock-server/src/agents.js`, the actual runtime generator creates deterministic codes in the format `AGENT-<uuid>` (e.g., `AGENT-22222222-...`), guaranteeing uniqueness across concurrent dynamic agent registrations.

### 29. How do HTTP `401` and `403` differ in the React frontend?
**Answer:** **HTTP `401 Unauthorized`** indicates a missing, malformed, or expired session token, so the frontend clears memory-only auth state and redirects to `/login`. **HTTP `403 Forbidden`** means the user is legitimately authenticated (e.g., an `APPROVER` visiting `/app/policies`), so the UI preserves their valid session and renders an accessible insufficient-authorization notice instead of logging them out.

### 30. What is the budget and deployment story for this project?
**Answer:** Additional software and cloud hosting expenditure is **₹0** because the entire stack is open-source, runs locally on `127.0.0.1`, uses existing ChatGPT Plus / Claude Free accounts, and uses an encrypted HTTPS tunnel for remote MCP testing without buying a domain or VPS. The only optional target outlay is **₹1,200–₹2,500** for ESP32 prototyping hardware.
