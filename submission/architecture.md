# AgentShield — System, MCP, Deployment & Hardware Architecture

This document explains the five core architectural views of **AgentShield** and explicitly distinguishes **implemented**, **in-progress**, and **proposed** components.

---

## 1. Complete System Architecture

![AgentShield Complete Architecture](./architecture.svg)

AgentShield enforces a strict three-way separation of authority:
1. **Untrusted Proposal Clients (`agent/`, or proposed ChatGPT / Claude via MCP):** Reason about tasks and propose structured actions. They never hold database credentials, never calculate authoritative risk scores, and never execute privileged tools directly.
2. **Trusted Governance Gateway (`mock-server/` today; `backend/` Spring Boot target):** Validates caller identity, enforces least-privilege permissions and mandatory policies, evaluates risk (`0–100`), persists immutable canonical UTF-8 SHA-256 request hashes, and records append-only redacted audit events.
3. **Human Oversight Console (`frontend/`) & Physical/Digital Targets:** Authorized `ADMIN` and `APPROVER` operators inspect requests and decide `PENDING` approvals before the Trusted Execution Gateway atomically claims `EXECUTING` and runs allowlisted operations.

### Implementation Status Breakdown

| Component | Technology | Status |
|---|---|---|
| React Governance Console | React 19, TypeScript, Vite 6, Tailwind CSS v4, Axios, Lucide | **Implemented** (9 MVP views; `AI Integrations` UI proposed) |
| Development Mock Gateway | Node.js 24, **Fastify 5.12.8**, `@fastify/cors`, AJV, `jose`, `canonicalize`, `node:sqlite`, Argon2id | **Implemented** (all 13 OpenAPI v0.2.1 ops; dev loopback only) |
| Python Governance Agent | Python 3.10+ standard library (`scenario_demo.py`, `agentshield_client.py`) | **Implemented** (6 deterministic synthetic scenarios) |
| Universal MCP Server Adapter | Model Context Protocol adapter + separate external OAuth/token boundary | **Phase 48.2 In Progress** (Codex track; MCP tests pending) |
| ChatGPT Plus / Claude Free Links | ChatGPT (`Server URL` / `Tunnel`, `OAuth` / `None` / `Either`); Claude connector URL | **UI Forms Confirmed / Preferred Auth: Mandatory OAuth / Remote & Live Voice Pending** |
| Target Production Backend | Spring Boot, Java 21 LTS, Spring Security, JPA, PostgreSQL (`agentshield_app`) | **Proposed / Reserved** (unavailable in current checkout) |
| Physical Appliance Control | ESP32 microcontroller, MQTT broker, relays, independent offline fire circuit | **Proposed** |

---

## 2. Governance & Human Approval Workflow

![AgentShield Governance Workflow](./governance-workflow.svg)

* **8-Step Decision Order:**
  1. Reject malformed JSON, unknown actions, invalid action-resource pairs, or spoofed fields (`riskScore`, `resourceSensitivity`, `decision`, `status`, `agentId`) with `HTTP 400`. Unknown/invalid `X-API-Key` returns `HTTP 401`.
  2. If the recognized agent is `DISABLED`, record `201` `{ decision: "BLOCK", status: "BLOCKED" }`.
  3. Check explicit `(agent_id, action_type, resource_pattern)` grant in `permissions`. Missing grant -> `BLOCK` regardless of risk score.
  4. Check enabled `BLOCK` policies in `policies`. Matching `BLOCK` -> `BLOCK` (`riskScore` may be `null` on early denial).
  5. Compute server-side risk (`0–100`) from trusted resource sensitivity and action rules.
  6. If a matching `REQUIRE_APPROVAL` policy applies -> `HUMAN_APPROVAL` (`PENDING`, 15-minute server expiry).
  7. Low risk (`0–29`) -> `ALLOW`; Medium risk (`30–69`) -> `ALLOW` if `ALLOW_WITH_LOG` policy matches, otherwise `HUMAN_APPROVAL`; High risk (`70–100`) -> `HUMAN_APPROVAL` (or `BLOCK`).
* **Approval & Execution Integrity:**
  * `POST /api/approvals/{requestId}/decision` binds `APPROVE` or `REJECT` to one UUID v4 and its stored SHA-256 hash (`409` on concurrent/invalid transitions, `410` after expiry).
  * `POST /api/executions` accepts `{ "requestId": "..." }` **only**—never replacement parameters. It re-verifies agent status, grants, policies, hash integrity, and expiry, atomically transitions `ALLOWED`/`APPROVED` -> `EXECUTING` to block replay (`409`), and records `EXECUTED` or terminal `FAILED` with no silent retry.

---

## 3. ChatGPT & Claude MCP Connectivity (In-Progress Immediate Priority)

```mermaid
flowchart LR
  CG["ChatGPT Plus\n(Custom MCP UI: URL/Tunnel,\nAuth: OAuth / None / Either)"]
  CL["Claude Free\n(Custom Connector URL form)"]
  EXT["External MCP Auth Boundary\n(Preferred: Mandatory OAuth)\nSEPARATE from X-API-Key"]
  MCP["Universal MCP Server Adapter\n(Phase 48.2 In Progress — Codex Track)"]
  INT["Internal Agent Auth\n(Scoped X-API-Key in private config)"]
  GW["AgentShield Gateway\n(/api/requests, /api/requests/{id}/status, /api/executions)"]

  CG -->|"HTTPS (Tunnel / Reverse Proxy)"| EXT
  CL -->|"HTTPS / Remote MCP"| EXT
  EXT --> MCP --> INT --> GW
```

* **Credential Separation (Mandatory Rule):** External MCP authentication (e.g., OAuth/bearer tokens presented by ChatGPT Plus or Claude Free to the MCP adapter) is **strictly separate** from internal AgentShield `X-API-Key` credentials. External AI platforms never receive the raw AgentShield agent key or any human `ADMIN`/`APPROVER` JWT.
* **Confirmed Platform Surfaces (Remote & Live Execution Pending):**
  * **ChatGPT Plus:** Custom MCP configuration form, `Server URL` and `Tunnel` options, and authentication modes (`OAuth`, `No authentication`, `OAuth or no authentication`) are visible in the UI.
  * **Claude Free:** Custom connector URL configuration form is visible in the UI.
  * **Preferred Remote Authentication:** **Mandatory OAuth** is required for remote governance exposure.
  * *Honest Status:* Phase `48.2` local MCP implementation is in progress; actual remote installation, OAuth token exchange, tunnel eligibility, live tool invocation, and ChatGPT Live voice compatibility remain **pending / unverified**.

---

## 4. Secure Hybrid Deployment Architecture

![AgentShield Deployment Architecture](./deployment-architecture.svg)

* **Local Development:** Fastify mock (`127.0.0.1:8081`), Vite React (`localhost:5173`), and Python CLI run strictly on loopback with CORS restricted to `http://localhost:5173`.
* **Remote MCP Connectivity:** External cloud clients connect through an encrypted HTTPS tunnel or TLS reverse proxy to the **MCP Adapter** only—never directly to the SQLite/PostgreSQL database or raw development mock port without authentication.
* **Target Production Packaging:** React static `dist/` served behind Nginx/Caddy TLS (`443`), Spring Boot Java 21 backend (`8080`), PostgreSQL (`5432`, restricted `agentshield_app` role), and optional Docker Compose orchestration (future scope).

---

## 5. ESP32 & MQTT Physical Appliance Governance (Proposed)

![AgentShield Hardware Architecture](./hardware-architecture.svg)

* **Primary Hardware Objective:** Govern physical appliance actuation via an **ESP32** controller subscribed to a **Gateway-authenticated MQTT broker**:
  1. **Authorized Lighting Control (`ALLOW`):** Low-risk room/bench lighting toggles execute automatically after gateway validation.
  2. **Restricted Appliance Operation (`HUMAN_APPROVAL`):** High-power or restricted appliance loads pause in the Approval Center until an `ADMIN`/`APPROVER` approves before expiry.
  3. **Safety-Disable Attempt (`BLOCK`):** Any AI proposal to silence, disable, or bypass fire/safety mechanisms is blocked unconditionally by mandatory policy and has zero physical actuator path.
* **Independent Offline Fire Safety (Proposed Design Requirement — Not Yet Implemented):** Local smoke/flame/temperature sensors are designed as an autonomous hardware cutoff/alarm domain independent of AI, MQTT, Spring Boot, or internet connectivity, with optional read-only telemetry when online. Physical air-gap isolation and hardware wiring have not yet been implemented.
