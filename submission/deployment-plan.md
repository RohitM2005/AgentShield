# AgentShield — Deployment Plan

> **Scope & Status Note:** AgentShield separates **Verified Local Development** (implemented in `frontend/`, `mock-server/`, and `agent/`) from **In-Progress Authenticated MCP Edge** (Codex track) and **Target Production / Container Packaging** (`backend/` Spring Boot + PostgreSQL, ESP32/MQTT bridge). No unverified cloud host or paid domain is required for submission.

---

## 1. Environment Matrix

| Stage | Topology & Binding | Auth & Transport | Status |
| :--- | :--- | :--- | :--- |
| **1. Local Development** | `frontend/` (`localhost:5173`), `mock-server/` (`127.0.0.1:8081`), `agent/` CLI | Loopback HTTP (`VITE_API_MODE=mock`); HS256 JWT in memory; SHA-256 digested `X-API-Key` + Argon2id passwords | **Implemented** |
| **2. Authenticated MCP Connectivity** | Local or edge MCP Adapter translating external tool calls -> `127.0.0.1:8081` | **External:** OAuth / Connector Bearer token<br>**Internal:** Separate `X-API-Key` inside adapter | **In Progress / Unverified** |
| **3. Secure HTTPS Tunnel** | Temporary encrypted outbound TLS tunnel exposing *only* the MCP Adapter HTTPS endpoint to ChatGPT Plus / Claude Free | TLS terminated at tunnel edge; loopback gateway (`:8081`) & React (`:5173`) remain private | **Proposed (Zero-Domain)** |
| **4. HTTPS Production / Target Backend** | Reverse proxy (`Nginx`/`Caddy`) + Spring Boot (`127.0.0.1:8080`) + PostgreSQL (`agentshield_app`) | HTTPS TLS 1.2+, HSTS, rate limiting, `VITE_API_MODE=live` | **Target (Pending Dev 2)** |
| **5. Containerized Stack** | Docker Compose (`frontend`, `backend`, `postgres`, `mcp-adapter`, optional `mosquitto` MQTT) | Isolated internal bridge network; secrets injected via runtime env | **Future Scope** |

---

## 2. Stage 1 — Verified Local Development Setup (Windows CMD)

All core modules run directly on localhost with zero cloud dependency:

1. **Governance Mock Server (`127.0.0.1:8081`):**
   - Runtime: Node.js `>=24.12.0 <25` using **Fastify 5.12.8** + SQLite (`node:sqlite`, `.local/mock.sqlite`).
   - CORS strictly restricted to `http://localhost:5173`.
   - `16 KiB` request payload ceiling (`bodyLimit`).
2. **React Operator Console (`http://localhost:5173`):**
   - Configured explicitly with `VITE_API_MODE=mock` and `VITE_API_BASE_URL=http://127.0.0.1:8081/api`.
   - Automatic fallback from `live` (`:8080`) to `mock` (`:8081`) is strictly disabled.
3. **Python Terminal Agent (`agent/`):**
   - Python `>=3.10` standard library only.
   - Authenticates to `127.0.0.1:8081/api` via `AGENT_API_KEY` stored locally in `agent/.env` (excluded from Git via `.gitignore`).

---

## 3. Stage 2 & 3 — Authenticated MCP Connectivity & Secure HTTPS Tunnel

ChatGPT Plus and Claude Free require a publicly reachable **HTTPS** endpoint to reach a remote MCP server during evaluation.

### Architecture Rules (Mandatory Security Boundary)
- **Expose Only the MCP Adapter:** Never expose `mock-server` (`:8081`), `frontend` (`:5173`), or local SQLite/PostgreSQL ports directly to the public internet.
- **Credential Separation & Mandatory Remote OAuth:**
  - **External Leg (AI Host → Tunnel → MCP Adapter):** ChatGPT Plus shows `Server URL`, `Tunnel`, and auth modes (`OAuth`, `No authentication`, `OAuth or no authentication`), while Claude Free exposes a custom connector URL form. For remote AgentShield connectivity, **mandatory OAuth** is the required authentication posture (never `No authentication`).
  - **Internal Leg (MCP Adapter → AgentShield Gateway):** The MCP Adapter maps authenticated MCP tool calls to internal `POST /api/requests`, `GET /api/requests/{id}`, and `POST /api/executions` using its dedicated server-side `X-API-Key`. External clients never observe or transmit `X-API-Key`.
- **Zero-Domain Tunnel Approach:**
  - An ephemeral TLS tunnel maps an HTTPS `https://<ephemeral-subdomain>` URL to the local MCP Adapter port during demonstration sessions (subject to tunnel eligibility).
  - Because tunnel TLS termination avoids purchasing a DNS domain or renting a public VPS, additional software/hosting cost remains **₹0**.
- **Verification Note:** Phase `48.2` local MCP implementation is currently in progress; actual remote installation, OAuth exchange, tunnel eligibility, tool invocation, and Live voice compatibility remain **pending / unverified**.

---

## 4. Stage 4 — HTTPS Deployment & Spring Boot Target (`backend/`)

When Developer 2 delivers the Spring Boot 3 / Java 21 + PostgreSQL backend:

1. **Database Least Privilege:** PostgreSQL connects strictly as `agentshield_app` with schema-scoped DML privileges (no `SUPERUSER` role in application runtime).
2. **TLS Termination Beyond Loopback:** `mock-server/M4-verification.md` explicitly notes that cleartext HTTP is acceptable *only* on `127.0.0.1`. Any multi-machine or LAN/cloud deployment (including remote ESP32 MQTT over TLS / MQTTS) requires a TLS reverse proxy enforcing TLS 1.2+, HSTS, and request rate limiting.
3. **Frontend Mode Switch:** Rebuild `frontend/` with explicit `VITE_API_MODE=live` and `VITE_API_BASE_URL=https://<api-host>/api` (or `http://127.0.0.1:8080/api` behind loopback).

---

## 5. Stage 5 — Future Containerized Deployment (Docker Compose)

Planned post-submission packaging (not implemented in current checkout):
- **Containers:** `postgres` (persistent volume, `agentshield_app` user), `backend` (Spring Boot JAR), `mcp-adapter` (isolated MCP server), `frontend` (static Nginx bundle), and optional `mosquitto` (authenticated MQTT broker with ACLs for ESP32 topics).
- **Network Isolation:** Only `frontend` (`443`) and `mcp-adapter` (`443/mcp`) bind to external ingress; `backend` and `postgres` reside on an internal Docker bridge network with zero public host ports.

---

## 6. Software Expenditure Summary

- **Runtime & Infrastructure Cost:** **₹0** additional software or hosting spend (open-source stack + local workstation + eligible existing ChatGPT Plus / Claude Free accounts + free ephemeral tunnel tier). Refer to [budget.md](budget.md) for full hardware allowance details.
