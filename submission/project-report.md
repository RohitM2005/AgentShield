# AgentShield — A Model-Agnostic Security and Governance Framework for Autonomous AI Agents Across Digital and Physical Environments

| Field | Project & Institutional Placeholder |
| :--- | :--- |
| **Document Type** | Final-Year Engineering Major Project Report |
| **Institution / University** | `[INSTITUTION / UNIVERSITY NAME PLACEHOLDER]` |
| **Department** | `[DEPARTMENT NAME PLACEHOLDER]` |
| **Student(s) / Roll No(s)** | `[STUDENT 1 NAME & ENROLLMENT PLACEHOLDER]` · `[STUDENT 2 NAME & ENROLLMENT PLACEHOLDER]` |
| **Project Guide / Supervisor** | `[PROJECT GUIDE NAME & DESIGNATION PLACEHOLDER]` |
| **Academic Year / Date** | `[ACADEMIC YEAR / SUBMISSION DATE PLACEHOLDER]` |
| **Signatures** | `[STUDENT / GUIDE / HOD SIGNATURES PLACEHOLDER — DO NOT FABRICATE]` |
| **API Contract Baseline** | Provisional OpenAPI v0.2.1 (13 operations; Developer 2 formal approval pending) |
| **Target Expenditure** | ₹0 additional software/hosting cost; ₹1,200–2,500 hardware allowance (proposed) |

### Table of Contents
1. Abstract · 2. Introduction · 3. Problem Statement · 4. Objectives · 5. Existing System · 6. Proposed System · 7. Literature and Technical Background · 8. System Requirements · 9. Architecture · 10. Module Descriptions · 11. Governance Algorithm · 12. Security Mechanisms · 13. MCP Integration · 14. Personal Data Protection · 15. Hardware Integration · 16. Deployment · 17. Testing · 18. Results · 19. Limitations · 20. Future Scope · 21. Conclusion · 22. Verified References

---

## 1. Abstract

Autonomous AI agents powered by Large Language Models (LLMs) and tool-calling protocols such as the Model Context Protocol (MCP) can read confidential records, modify reports, trigger bulk communications, and interact with physical IoT actuators. However, granting AI agents direct credentials to databases, APIs, or hardware brokers creates severe security risks when prompt injection, hallucination, or misconfiguration occurs. **AgentShield** addresses this problem through a model-agnostic security and governance gateway built on a single principle: **the agent proposes; the backend decides; the trusted gateway executes**. Every proposed action is authenticated, strictly validated against canonical schemas, checked against explicit least-privilege permissions and mandatory policies, scored for risk (`0–100`), routed for human approval when required (`15`-minute server-side expiry), bound with a canonical UTF-8 SHA-256 hash, atomically locked (`EXECUTING`) to stop replay attacks, and logged in an append-only redacted audit trail. In the current checkout, the React Hybrid Monochrome dashboard (`frontend/`, 9 views), Python standard-library governance CLI (`agent/`), and Fastify 5.12.8 + SQLite development gateway (`mock-server/`, all 13 OpenAPI v0.2.1 operations) are implemented and locally tested, while Universal MCP integration for ChatGPT Plus and Claude Free is actively in progress, the Spring Boot/PostgreSQL backend (`backend/`) remains reserved for Developer 2, and ESP32/MQTT physical appliance governance is specified as proposed hardware architecture with independent offline fire safety.

---

## 2. Introduction

Modern AI assistants are transitioning from passive text generators into active agents capable of invoking external tools. While protocols such as OpenAI function calling and Anthropic's Model Context Protocol (MCP) standardize how models discover and invoke tools, they do not inherently provide enterprise governance boundaries: independent permission tables, mandatory policy overrides, human-in-the-loop expiry queues, or cryptographic request binding between approval and execution. AgentShield introduces an explicit enforcement gateway between untrusted AI clients (Python agents, ChatGPT, Claude, or future LLM providers) and protected digital or physical targets.

---

## 3. Problem Statement

When AI agents connect directly to operational systems:
1. **Prompt-level guardrails fail under adversarial input:** Instructions telling a model *"never delete important files"* are probabilistic and vulnerable to prompt injection.
2. **Over-privileged credentials amplify blast radius:** An agent given database or email credentials can bypass intended workflow limits.
3. **Parameter tampering and replay attacks:** Without binding approvals to immutable request payloads and atomic execution claims, a compromised client could substitute parameters after approval or replay one approval multiple times.
4. **Physical safety hazards:** Connecting AI directly to IoT relays without hardwired offline interlocks risks unsafe physical states or disabled alarms if AI or internet connectivity fails.

---

## 4. Objectives

1. Enforce zero-trust separation so AI clients only propose actions and never evaluate permissions, risk, or approvals.
2. Provide deterministic governance decisions (`ALLOW`, `BLOCK`, `HUMAN_APPROVAL`) using an 8-step rule order where explicit permissions and `BLOCK` policies override risk scores.
3. Implement human-in-the-loop approval with server-enforced expiry (default 15 minutes), concurrency control (`HTTP 409`), and role separation (`ADMIN` vs. `APPROVER`).
4. Prevent post-approval parameter tampering and execution replay via canonical SHA-256 request hashes, `requestId`-only execution payloads, and atomic `EXECUTING` state transitions.
5. Support model-agnostic integration via REST (`X-API-Key`) and in-progress Universal MCP connectivity for ChatGPT Plus and Claude Free with separate external MCP authentication.
6. Extend governance to physical ESP32/MQTT appliance control while keeping independent fire safety operational offline without AI or internet.

---

## 5. Existing System

In conventional tool-using AI deployments:
* Tool wrappers execute directly inside the agent process or via unauthenticated local scripts.
* Authorization relies on static API keys embedded in agent runtime environments with broad permissions.
* Logging is scattered across console output rather than stored as structured, redacted audit events.
* High-risk actions either run unchecked or rely on fragile client-side chat prompts that cannot enforce expiry, concurrency locks, or immutable payload hashes.

---

## 6. Proposed System

AgentShield inserts a centralized governance gateway (`POST /api/requests`, `GET /api/requests/{id}/status`, `POST /api/executions`) and an administrative console (`frontend/`):
* **Implemented MVP Slice:** Python standard-library agent (`agent/`), React TypeScript dashboard (`frontend/`), and Fastify 5.12.8 + SQLite development gateway (`mock-server/`) covering all 13 OpenAPI v0.2.1 operations on loopback (`127.0.0.1:8081` / `localhost:5173`).
* **In-Progress Submission Priority:** Universal MCP adapter bridging **ChatGPT Plus** and **Claude Free** to AgentShield using external MCP auth separated from internal `X-API-Key` credentials.
* **Reserved / Proposed Target System:** Spring Boot + Java 21 LTS + PostgreSQL (`backend/`, restricted `agentshield_app` DB account) and ESP32 + MQTT physical appliance governance with independent offline fire-safety circuits.

---

## 7. Literature and Technical Background

AgentShield builds on established open standards and security engineering principles rather than proprietary black-box claims:
* **OpenAPI Specification 3.0.3:** Machine-readable contract (`docs/openapi.yaml`) enforcing strict JSON schemas (`additionalProperties: false`), UUID v4 identifiers, and UTC ISO-8601 timestamps.
* **RFC 8785 (JSON Canonicalization Scheme) & SHA-256:** Deterministic canonical serialization of `{ agentId, action, resource, params }` prior to SHA-256 hashing so approval and execution verify identical parameters.
* **Model Context Protocol (MCP):** Open client-server protocol enabling compatible AI platforms (ChatGPT, Claude) to invoke external tools; AgentShield treats MCP clients as untrusted proposers behind a separate authentication boundary.
* **Principle of Least Privilege & Fail-Closed Design:** Unknown actions, disabled agents, missing permissions, unreachable gateways, and expired approvals default strictly to denial (`BLOCK` / `401` / `403` / `410`).

---

## 8. System Requirements

### Software & Toolchain (Verified on Developer 1 Workstation)
* **Frontend:** React `19.x`, TypeScript `~5.7.2`, Vite `6.x`, Tailwind CSS `v4`, React Router `v7`, Axios, Lucide React, self-hosted `@fontsource/*` (`Space Grotesk`, `Inter`, `JetBrains Mono`).
* **Development Gateway:** Node.js `v24.12.0` (`npm 11.6.2`), Fastify `5.12.8`, `@fastify/cors`, AJV `8.20.0`, `jose`, `canonicalize`, built-in `node:sqlite`, Argon2id.
* **Python Agent:** Python `3.10.11` / `3.14.2` (standard library only; zero third-party pip packages required).
* **Target Backend (Reserved for Developer 2):** Java 21 LTS (Eclipse Temurin), Spring Boot (Spring Web, Security, Data JPA, Validation — no Lombok), PostgreSQL `16`/`17`, Maven Wrapper (`mvnw.cmd`).
* **OS / Shell:** Windows 10/11 Command Prompt (`CMD`).

### Hardware Requirements (Proposed Physical Extension)
* Standard development laptop/PC (8 GB+ RAM) for software stack.
* Proposed ESP32 node, relay module, smoke/flame sensor, buzzer, indicator LEDs, and power supply within an estimated ₹1,200–2,500 allowance (unpurchased/untested).

---

## 9. Architecture

Refer to [architecture.md](./architecture.md) and the four visual diagrams:
* Complete System & MCP Architecture: [architecture.svg](./architecture.svg)
* Governance & Human Approval Workflow: [governance-workflow.svg](./governance-workflow.svg)
* Hybrid Deployment & MCP Connectivity: [deployment-architecture.svg](./deployment-architecture.svg)
* ESP32 + MQTT Physical Appliance Governance: [hardware-architecture.svg](./hardware-architecture.svg)

---

## 10. Module Descriptions

1. **`frontend/` (Developer 1 — Implemented):** Public Landing page, split-screen Login (`POST /api/auth/login`), Security Overview (`GET /api/dashboard/stats` + recent activity), Agent Management (`GET/POST /api/agents`, `PATCH /api/agents/{id}/status`, masked one-time `apiKey` modal with clipboard warning & memory wipe), Action Requests (`GET /api/requests` with 9 lifecycle states, 3 decisions, `Not evaluated` null risk handling, detail drawer), Approval Center (`GET /api/requests/pending`, `POST /api/approvals/{requestId}/decision` with 2–500 char mandatory comment, `409`/`410` handling), Audit Logs (`GET /api/audit` with UUID/eventType/search filters & redacted detail drawer), Security Policies (read-only `GET /api/policies`), and Agent Playground (educational scenario explorer + confirmed M5 Python CLI handoff).
2. **`mock-server/` (Codex — Implemented):** Fastify 5.12.8 loopback server enforcing OpenAPI v0.2.1 schemas via AJV, Argon2id user password hashing, SHA-256 hashed agent keys, canonical request hashing, atomic SQLite transitions, simulated sandbox storage/outbox, and append-only triggers.
3. **`agent/` (Codex — Implemented):** Standard-library Python CLI (`scenario_demo.py`, `agentshield_client.py`, `tools.py`, `agent.py`, `config.py`, `transport.py`) executing `list`, `run <scenario>`, `all`, `status <UUID>`, and `resume <UUID>` with a 120-second local polling bound and fail-closed error handling.
4. **`backend/` (Developer 2 — Reserved / Unavailable in Checkout):** Intended Spring Boot + PostgreSQL implementation (`auth`, `agents`, `requests`, `policy`, `risk`, `decision`, `approvals`, `execution`, `audit`, `dashboard`, `config`). Not present in this checkout.
5. **Universal MCP Adapter (Codex — In Progress):** Translates ChatGPT/Claude MCP tool invocations into AgentShield proposals using separate external MCP authentication.

---

## 11. Governance Algorithm

The deterministic 8-step evaluation order (`mock-server/src/governance.js` / target backend) guarantees policy precedence over numeric risk scores:
1. Validate agent `X-API-Key` -> `401` if invalid/missing. Validate strict JSON body -> `400` on unknown actions, mismatched canonical `(action, resource)`, or spoofed fields.
2. If `agent.status === 'DISABLED'` -> `BLOCK` (`BLOCKED`).
3. If no exact `(agent_id, action, resource)` permission row exists -> `BLOCK` (`BLOCKED`, early deny `riskScore: null`).
4. If an enabled `BLOCK` policy matches `(action, minSensitivity)` -> `BLOCK` (`BLOCKED`, early deny `riskScore: null`).
5. Compute risk score (`0–100`) and plain-language `riskFactors` solely from backend resource sensitivity and action rules.
6. If an enabled `REQUIRE_APPROVAL` policy matches -> `HUMAN_APPROVAL` (`PENDING`, `expiresAt = now + 15m`).
7. Otherwise evaluate thresholds: `0–29` -> `ALLOW`; `30–69` -> `ALLOW` when `ALLOW_WITH_LOG` policy matches, else `HUMAN_APPROVAL`; `70–100` -> `HUMAN_APPROVAL`.
8. Persist immutable request + SHA-256 hash and append audit record.

---

## 12. Security Mechanisms

| Security Control | Status | Mechanism |
|---|---|---|
| **Zero Client Trust** | Implemented (`mock-server` & `frontend`) | `additionalProperties: false` rejects spoofed `riskScore`, `resourceSensitivity`, `decision`, `status`, or `agentId` (`400`). |
| **Memory-Only Human JWT** | Implemented (`frontend`) | React `AuthContext` state only (`no localStorage/sessionStorage`); non-login `401` clears session; `403` preserves session. |
| **One-Time Agent `X-API-Key`** | Implemented (`mock-server` & `frontend`) | Cryptographically generated, SHA-256 digested at rest, returned once with `Cache-Control: no-store`, cleared on modal close/navigation/logout. |
| **Immutable Hash & Replay Lock** | Implemented (`mock-server`) | Canonical SHA-256 request hash verified before execution; atomic `EXECUTING` claim prevents duplicate runs (`409`). |
| **Approval Expiry & Concurrency** | Implemented (`mock-server` & `frontend`) | Server checks `15`-minute deadline (`410` on expiry); serialized transitions ensure single reviewer winner (`409`). |
| **External vs. Internal MCP Auth** | In Progress / Proposed | MCP adapter validates external OAuth/connector tokens independently from internal AgentShield `X-API-Key`. |
| **Least-Privilege DB (`agentshield_app`)** | Proposed (`backend/`) | Target PostgreSQL role avoids `postgres` superuser; pending Developer 2 backend delivery. |

---

## 13. MCP Integration

* **Goal:** Allow **ChatGPT Plus** and **Claude Free** to propose AgentShield-governed actions through a Universal MCP Server without trusting the external LLM or exposing AgentShield internal credentials.
* **Observed Account Surfaces:** ChatGPT Plus displays the Custom MCP configuration form (`Server URL`, `Tunnel` option, and authentication modes: `OAuth`, `No authentication`, and `OAuth or no authentication`). Claude Free displays the Custom Connector URL configuration form. **Preferred remote authentication is mandatory OAuth.**
* **Current Status:** Phase `48.2` local MCP adapter implementation and its security test suite are currently in progress on Codex's track. Actual remote installation, OAuth exchange, tunnel eligibility, tool invocation, ChatGPT Live voice compatibility, and the proposed `AI Integrations` React page remain **pending and unverified**.

---

## 14. Personal Data Protection

* **100% Synthetic Fixtures:** All six actions operate strictly on synthetic datasets (`customers-db`, `quarterly-report`, `mail-drafts`, `bulk-mailer`, `archive-files`, `security-config`) in `demo-data/` and local sandbox tables.
* **No Real External Effects:** `SEND_BULK_EMAIL` writes to a simulated DB outbox table (`SANDBOX_OUTBOX_SEND`); `DELETE_FILE` validates canonical relative paths against traversal/symlink escapes inside sandbox storage.
* **Response & Audit Redaction:** List/detail/audit responses redact sensitive free-form parameters; neither React nor the terminal exposes raw secrets. *(Limitation noted in `mock-server/M4-verification.md`: free-text `reason` and approval `comment` are stored locally in SQLite, so operators must never type real PII/secrets into prompts.)*

---

## 15. Hardware Integration (Proposed ESP32 & MQTT)

AgentShield's proposed physical governance module targets real-world appliance safety:
1. **Authorized Lighting Control (`ALLOW`):** Low-risk lighting relay commands execute after gateway permission & policy approval.
2. **Restricted Appliance Operation (`HUMAN_APPROVAL`):** High-load appliances wait for explicit human confirmation in the Approval Center before the gateway publishes a signed MQTT command (nonce + timestamp) to the ESP32.
3. **Safety-Override Blocking (`BLOCK`):** Attempts by any AI agent to silence or disable safety circuits are blocked unconditionally at the policy layer and lack physical wiring to override hardware interlocks.
4. **Independent Offline Fire Safety (Proposed Design Requirement):** Smoke/flame/temperature sensors are planned as an autonomous local cutoff relay and alarm circuit designed to run without Wi-Fi, MQTT, AI, or internet access *(not yet built or physically tested; physical air-gap isolation is a design requirement, not an implemented state)*.

---

## 16. Deployment

See [deployment-plan.md](./deployment-plan.md) and [deployment-architecture.svg](./deployment-architecture.svg). The immediate submission runs at **₹0 additional software/hosting cost** using loopback development services, optional encrypted HTTPS tunnels for remote MCP testing, TLS termination beyond loopback, and future Docker Compose packaging for the Spring Boot + PostgreSQL target.

---

## 17. Testing

Full test records and `[PENDING]` Phase 48.2 / MCP / hardware placeholders are tracked in [testing-evidence.md](./testing-evidence.md). Summary of **verified checks** (including the **Codex Phase 48.1 regression report**):
* **OpenAPI Spec (`docs/openapi.yaml`):** Redocly CLI `@2.89.0` lint passed (`0` errors, `3` reviewed non-blocking warnings).
* **Automated Test Suite (`65/65` passed — Codex Phase 48.1 report):** Mock server (`33/33`), Python unit tests (`20/20`), Frontend security tests (`11/11`), and Isolated HTTP integration covering all six canonical scenarios (`1/1`).
* **Browser & Static Checks (Codex Phase 48.1 report — reported separately):** Chromium browser assertions (`36/36` passed), independent browser redirect protection verification (`passed`), frontend production build (`passed`, with remaining Vite chunk warning `515.94 kB`), and frontend lint (`passed`).
* **Pending Work:** Phase `48.2` local MCP tests, remote ChatGPT/Claude MCP execution, Developer 2's Spring Boot `backend/`, and ESP32 hardware tests remain `[PENDING]`.

---

## 18. Results

The implemented MVP slice proves end-to-end deterministic governance across all six canonical actions in isolated mock/agent runs:
* `READ_CUSTOMERS` (`65`, `ALLOW_WITH_LOG`), `UPDATE_REPORT` (`35`, `ALLOW_WITH_LOG`), and `DRAFT_EMAIL` (`5`, default low risk) execute once and reach `EXECUTED`.
* `SEND_BULK_EMAIL` (`75`, `REQUIRE_APPROVAL`) pauses at `PENDING`, transitions to `APPROVED` on human approval, and reaches `EXECUTED`.
* `DELETE_FILE` (`90`, `REQUIRE_APPROVAL`) pauses at `PENDING`, transitions to `REJECTED` on human rejection, and prevents execution.
* `CHANGE_SECURITY_SETTING` (`BLOCK` policy override) fails closed immediately as `BLOCK` / `BLOCKED` with `riskScore: null` (`Not evaluated`).
* Dashboard metrics track `totalRequests: 6, allowed: 3, blocked: 1, pending: 0, executed: 4` and `riskDistribution: { low: 1, medium: 2, high: 2 }` in the isolated M4 run (`mock-server/M4-verification.md`).

---

## 19. Limitations

See [limitations.md](./limitations.md) for the full list, including: `backend/` Spring Boot/PostgreSQL unavailability in checkout, pending Developer 2 contract sign-off, unverified live ChatGPT/Claude MCP connections, synthetic-only sandbox effects, no rate limiting in mock mode, and non-cryptographic audit storage in MVP.

---

## 20. Future Scope

1. Complete Developer 2's Spring Boot (`Java 21 LTS`) + PostgreSQL (`agentshield_app`) `backend/` integration and live-mode parity testing.
2. Finalize and verify Universal MCP Server connectivity with ChatGPT Plus and Claude Free plus the proposed `AI Integrations` React page (`/app/integrations`).
3. Add ESP32 + MQTT physical appliance governance with signed commands and hardwired offline fire-safety verification.
4. Enable Gemini Flash function calling (`llm_provider.py`), interactive policy management, rate limiting, and hash-chained audit logs post-review.

---

## 21. Conclusion

AgentShield demonstrates a practical, model-agnostic security architecture for governing autonomous AI agents. By separating untrusted AI proposals from deterministic policy evaluation, expiring human approvals, canonical SHA-256 request binding, and atomic single-execution controls, the platform ensures that AI reasoning cannot bypass human or institutional boundaries across digital and physical environments.

---

## 22. Verified References

1. Project Repository Specifications (local checkout): `docs/api-contract.md` (v0.2.1), `docs/openapi.yaml` (OpenAPI 3.0.3), `docs/architecture.md`, `docs/demo-provisioning.md`, `SECURITY.md`, `mock-server/M4-verification.md`, `agent/README.md`.
2. OpenAPI Initiative — *OpenAPI Specification v3.0.3*: https://spec.openapis.org/oas/v3.0.3
3. Internet Engineering Task Force (IETF) — *RFC 8785: JSON Canonicalization Scheme (JCS)*: https://www.rfc-editor.org/rfc/rfc8785
4. Internet Engineering Task Force (IETF) — *RFC 7519: JSON Web Token (JWT)*: https://www.rfc-editor.org/rfc/rfc7519
5. Anthropic / Open Standard — *Model Context Protocol (MCP) Specification*: https://modelcontextprotocol.io/
6. Fastify Web Framework (v5.x Documentation): https://fastify.dev/docs/latest/
7. React (`v19`), Vite (`v6`), and Tailwind CSS (`v4`) Official Documentation: https://react.dev/ , https://vite.dev/ , https://tailwindcss.com/
8. Python `3` Standard Library Documentation (`urllib`, `argparse`, `unittest`): https://docs.python.org/3/library/
9. OWASP Foundation — *OWASP API Security Top 10* and *OWASP Top 10 for Large Language Model Applications* (conceptual security baselines): https://owasp.org/
