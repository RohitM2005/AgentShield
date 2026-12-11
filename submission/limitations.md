# AgentShield — Project Limitations

> **Engineering Transparency:** This document lists exact technical, architectural, and verification limitations observed in the current repository checkout (`feature/frontend-agent`). None of these items are concealed in presentation or viva answers.

---

## 1. Backend Availability & Multi-Developer Integration
- **Spring Boot + PostgreSQL Unavailable in Checkout:** The `backend/` directory contains only placeholder documentation (`README.md` and `.env.example`). Developer 2's Spring Boot implementation, PostgreSQL schema migrations, and formal sign-off on OpenAPI contract `v0.2.1` remain pending and unverified in this checkout.
- **Mock SQLite Parity Boundaries:** While `mock-server/` (`Fastify 5.12.8` + `node:sqlite`) implements all 13 provisional API operations and enforces atomic conditional updates, SQLite does not enforce every production PostgreSQL database privilege boundary (`agentshield_app` least-privilege role, PostgreSQL row locks, or Flyway audit immutability triggers).

## 2. MCP Connectivity Verification Status
- **Phase 48.2 In Progress / Remote MCP Unverified:** Although **ChatGPT Plus** exposes a custom MCP configuration form (`Server URL`, `Tunnel`, auth choices: `OAuth`, `No authentication`, `OAuth or no authentication`) and **Claude Free** exposes a custom connector URL form, Phase `48.2` local MCP implementation is still underway (Codex track). Actual remote installation, mandatory OAuth exchange, tunnel eligibility, tool invocation, and **Live voice compatibility** remain **pending / unverified**.
- **AI Integrations Console Page Deferred:** An in-app React `AI Integrations` management view has been designed as a proposal, not yet implemented in `frontend/`.

## 3. Transport, Rate Limiting & Data Hygiene in Development Mock
- **Loopback HTTP Only:** `mock-server` binds over cleartext HTTP on `127.0.0.1:8081` and includes no rate-limiting middleware; exposing endpoints beyond localhost requires an external TLS reverse proxy / encrypted tunnel.
- **Free-Text PII Discipline (`M4-verification.md` Medium Finding):** While structured sensitive email fields (`to`, `subject`) are replaced with `[REDACTED]` in operator responses, free-text `reason` and reviewer `comment` fields persist verbatim—operators and prompts must avoid placing real personal data in free-text fields.
- **One-Time Key & Clipboard Responsibility:** While React wipes temporary registration keys on modal close, route navigation, or logout and `POST /api/agents` sends `Cache-Control: no-store`, browser JavaScript cannot guarantee physical RAM erasure or automatically clear the operating system clipboard once an operator clicks Copy.

## 4. Client Session & Operational Ergonomics
- **Memory-Only JWT Trade-Off:** Storing human Bearer JWTs strictly in application memory defeats persistent `localStorage` XSS theft, but intentionally logs the operator out whenever the browser tab reloads.
- **Single-Node Mock Audit Sink:** Audit events write to the local `.local/mock.sqlite` file rather than an off-host append-only WORM/SIEM sink; an attacker with local filesystem write access could modify the local SQLite file.
- **No Self-Serve Permission Provisioning in UI:** By security rule, `ADMIN` users cannot assign resource permissions from React; in local dev, an operator runs `npm.cmd run provision-demo -- AGENT_UUID` in `mock-server/`.

## 5. Physical Hardware Implementation Scope
- **ESP32/MQTT Build & Offline Fire Safety Are Proposed Design Requirements:** Governed appliance relays (`ALLOW` lighting, `HUMAN_APPROVAL` restricted appliance, `BLOCK` safety override) and independent offline fire safety are specified architecturally as design requirements—**neither physical air-gap isolation nor hardware wiring has been implemented or tested**, pending actual hardware procurement (`₹1,200–₹2,500` allowance).

## 6. Pending Phase 48.2 & Static Bundle Observations
- **Phase 48.2 Local MCP & Final Screenshots Pending:** While **Codex Phase 48.1** verified `65/65` automated tests plus `36/36` separate Chromium assertions and browser redirect protection, Phase `48.2` local MCP tests, live remote MCP demos, Spring Boot verification, and final console screenshots remain `[PENDING]`.
- **Vite Bundle Size Warning:** The passing frontend production build currently logs one non-blocking bundle size warning (`515.94 kB`), attributable to self-hosted `@fontsource/*` fonts and React/Router modules without route-level code splitting.
