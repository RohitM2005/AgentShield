# AgentShield — 10-Minute Live Demonstration Script

> **Total Runtime:** 10 minutes  
> **Scope Demonstrated Live:** React Hybrid Monochrome Console (`http://localhost:5173`), Fastify `5.12.8` Mock Server (`http://127.0.0.1:8081/api`), and Python CLI Agent (`agent/scenario_demo.py`).  
> **Critical Database Rule:** Never reset or modify an active demonstration database silently. Choose **either Path A (Existing Populated Developer Environment)** OR **Path B (Fresh Isolated Demonstration Environment)** below. Never register or provision a second fully privileged demo agent inside the populated developer database—the demo provisioner supports **one** fully provisioned demo agent per database, and the populated developer database already contains **`AgentShield Demo Agent`**.

---

## Pre-Demo Environment Selection (Choose Path A or Path B)

### Path A — Existing Populated Demonstration Environment (Default Live Demo)
Use this path when demonstrating against the existing populated developer database:
- **Existing Provisioned Agent:** **`AgentShield Demo Agent`** is **already registered and provisioned** in the populated database.
- **Mandatory Constraint:**
  - **Do NOT** run `POST /api/agents` + `npm.cmd run provision-demo` to create another fully privileged demo agent in this database (the existing provisioner supports one fully provisioned demo agent per database).
  - **Do NOT** reset or wipe `.local/mock.sqlite`.
- **Preparation:** Start/verify `mock-server` (`127.0.0.1:8081`), `frontend` (`http://localhost:5173`), and verify `agent/.env` already targets the existing `AgentShield Demo Agent` key (keep `agent/.env` strictly hidden off-screen). Run `python scenario_demo.py list` in `agent/` to confirm CLI readiness.

### Path B — Fresh Isolated Demonstration Environment (Requires Separately Approved Setup)
Use this path **only** inside a separately approved, isolated temporary/clean directory or database instance (never touching the shared populated developer database):
1. With separate approval, start an isolated `mock-server` instance pointing to its own clean database.
2. Log into the React Console as `ADMIN` (`admin@agentshield.local`), register **one** demo agent (e.g., `AgentShield Demo Agent`) via **Agent Management**, store its one-time key off-screen in the isolated `agent/.env`, and provision it **once**:
   ```cmd
   npm.cmd run provision-demo -- AGENT_UUID
   ```
3. Do not reset or alter that isolated environment once the rehearsal/live session begins.

---

## Segment 1 — Public Landing Page & Auth Guard (0:00 – 1:30)

- **Screen:** `http://localhost:5173/` (Public Landing Page).
- **Actions:**
  1. Walk through the Obsidian hero (*"Intelligence. Under control."*), metallic sphere & contour motif, Governance Pillars, Six Canonical Actions, and Approval explanation.
  2. Click **Launch Console** -> routes cleanly to `/login`. Attempt visiting `/app/overview` directly while signed out -> verified redirect protection returns safely to `/login`.
- **Narration Key Points:**
  - Highlight the Hybrid Monochrome Console palette and explain that zero protected data or tokens exist in `localStorage` or `sessionStorage`.

---

## Segment 2 — Login, Provisioned Agent Inspection & Policies (1:30 – 3:30)

- **Screen:** `/login` → `/app/agents` → `/app/policies`.
- **Actions:**
  1. Sign in as `ADMIN` (`admin@agentshield.local`) in Path A (or your separately prepared isolated Path B user). Keep passwords off-screen.
  2. Open **Agent Management** (`/app/agents`):
     - In **Path A**, locate and point out the existing **`AgentShield Demo Agent`** (`ACTIVE`) and explain that new agents start with **zero permissions by default** (`Observer` / unprivileged agents fail closed) while **`AgentShield Demo Agent`** holds the database's single demo permission grant set. *(Do NOT register or provision another privileged agent in Path A.)*
     - In **Path B**, reference the single isolated agent provisioned during separately approved pre-demo setup.
  3. Open **Security Policies** (`/app/policies`) and inspect the read-only rules governing all six canonical actions (`READ_CUSTOMERS`, `UPDATE_REPORT`, `DRAFT_EMAIL`, `SEND_BULK_EMAIL`, `DELETE_FILE`, `CHANGE_SECURITY_SETTING`).
  4. Open **Agent Playground** (`/app/playground`), select `SEND_BULK_EMAIL`, and highlight the canonical payload preview (with `reason`), illustrative risk `75`, and verified Python CLI handoff command (`python scenario_demo.py run send-bulk-email`), noting that the browser holds zero `X-API-Key` credentials.

---

## Segment 3 — Live Python CLI Governance Runs & Approval Center (3:30 – 7:30)

- **Screen:** Terminal (`agent/`) side-by-side with Browser (`/app/approvals` and `/app/requests`).
- **Actions:**
  1. **Low/Medium Risk `ALLOW` Paths:**
     ```cmd
     python scenario_demo.py run draft-email
     python scenario_demo.py run read-customers
     ```
     Show `POST /api/requests` (`ALLOW`, risks `5` and `65`), `POST /api/executions` sending *only* `requestId`, and `EXECUTED` (`SANDBOX_DRAFT_CREATE`, `SANDBOX_READ_EXPORT`).
  2. **Mandatory Policy `BLOCK` Path:**
     ```cmd
     python scenario_demo.py run change-security-setting
     ```
     Show HTTP `403` `BLOCKED` returned immediately with `riskScore: null` (`Not evaluated` in the Action Requests drawer).
  3. **High-Risk `HUMAN_APPROVAL` — Approve Path:**
     ```cmd
     python scenario_demo.py run send-bulk-email
     ```
     Agent pauses and polls (`2s` interval, `120s` local poll timeout). Switch to Browser **Approval Center** (`/app/approvals`), open the pending `SEND_BULK_EMAIL` item (`riskScore: 75`, `[REDACTED]` parameters, 15-minute server deadline), click **Approve**, enter `"Approved synthetic campaign batch for demonstration"`, and confirm. Terminal automatically catches `APPROVED` and calls `POST /api/executions` -> `EXECUTED` (`SANDBOX_OUTBOX_SEND`).
  4. **High-Risk `HUMAN_APPROVAL` — Reject Path (RBAC Switch Optional):**
     ```cmd
     python scenario_demo.py run delete-file
     ```
     Optionally log out and log in as `approver@agentshield.local` (`APPROVER` sees *only* Approval Center in navigation). Click **Reject**, enter `"Rejected synthetic archive deletion per governance policy"`, and confirm. Terminal catches `REJECTED` and exits cleanly without execution.

---

## Segment 4 — Security Overview, Audit Trail & Target Roadmap (7:30 – 9:30)

- **Screen:** Browser (`/app/overview` → `/app/audit` as `ADMIN`) + Diagrams (`submission/*.svg`).
- **Actions:**
  1. Open **Security Overview** (`/app/overview`) and refresh metrics (`Total Requests`, `Allowed`, `Blocked`, `Pending`, `Executed`, and **Risk Distribution** chart explicitly excluding `null` risk scores).
  2. Open **Audit Logs** (`/app/audit`), filter by `eventType` (`REQUEST_EXECUTED` or `APPROVAL_DECIDED`), and inspect the JSON drawer (`requestHash`, `executionId`, `effectType`, `simulated: true`).
  3. Briefly show [architecture.svg](./architecture.svg) and [hardware-architecture.svg](./hardware-architecture.svg), stating accurately:
     - **MCP Integration:** Phase `48.2` local MCP implementation is in progress; ChatGPT Plus (`Server URL`, `Tunnel`, `OAuth` / `No authentication` / `OAuth or no authentication` options visible) and Claude Free (`custom connector URL` visible) target **mandatory OAuth** remotely, while remote installation, OAuth exchange, tunnel eligibility, tool invocation, and Live voice compatibility remain **pending/unverified**.
     - **Spring Boot Backend:** Reserved in `backend/` for Developer 2 (unavailable in checkout).
     - **Hardware:** Proposed ESP32 + MQTT appliance control (`ALLOW` lighting, `HUMAN_APPROVAL` restricted load, `BLOCK` safety override) and proposed independent offline fire-safety design requirement (not yet built).

---

## Segment 5 — Clean Session Teardown (9:30 – 10:00)

- Click **Logout** to clear the memory-only JWT and verify clean return to `/login`.
