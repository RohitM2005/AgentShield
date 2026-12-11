# AgentShield — 3-Minute Emergency Demo & Backup Video Plan

> **Purpose:** Fast fallback if evaluation timing drops to **3 minutes**, plus an offline **1080p MP4 backup video** plan.  
> **Database Hygiene Rule:** Never reset or overwrite the existing populated developer database. Follow **Path A** (existing already-provisioned **`AgentShield Demo Agent`**) for live/populated demonstrations, or **Path B** (separately approved isolated clean DB) only when a fresh baseline recording is explicitly authorized. Never provision a second fully privileged demo agent inside the populated developer database.

---

## Part 1 — 3-Minute Emergency Live Script (Path A Default)

**Precondition:** `mock-server` (`127.0.0.1:8081`) and `frontend` (`http://localhost:5173`) are already running against the populated developer database (**Path A** with pre-provisioned **`AgentShield Demo Agent`**), Browser is logged in as `ADMIN` on `/app/overview`, and `agent/.env` is already configured off-screen.

### Step 1 — 30-Second Framing (`0:00 – 0:30`)
- **Show:** Browser at `http://localhost:5173/app/overview`.
- **Say:** *"AgentShield is a model-agnostic governance gateway between autonomous AI agents and digital or physical targets. Using our pre-provisioned AgentShield Demo Agent, every action is proposed via `X-API-Key`, risk-scored and policy-checked server-side, queued for human approval when high-risk, and executed at most once."*

### Step 2 — Blocked Action & Auto-Allowed Action (`0:30 – 1:15`)
- **Run in Terminal (`agent/`):**
  ```cmd
  python scenario_demo.py run draft-email
  python scenario_demo.py run change-security-setting
  ```
- **Highlight:** `draft-email` auto-allows (`risk: 5`) and executes (`requestId` only -> `SANDBOX_DRAFT_CREATE`), while `change-security-setting` returns HTTP `403` `BLOCKED` with `riskScore: null` (mandatory `BLOCK` short-circuits scoring).

### Step 3 — Live Human Approval Pause & Execution (`1:15 – 2:25`)
- **Run in Terminal (`agent/`):**
  ```cmd
  python scenario_demo.py run send-bulk-email
  ```
- **Switch to Browser -> `/app/approvals`:** Open the pending `SEND_BULK_EMAIL` request (`risk: 75`, `[REDACTED]` params), click **Approve**, enter `"Approved synthetic Q4 campaign"`, and confirm.
- **Return to Terminal:** Within ~2 seconds, the polling Python agent detects `APPROVED` and completes `POST /api/executions` -> `EXECUTED` (`SANDBOX_OUTBOX_SEND`).

### Step 4 — Audit Proof & Honest Roadmap Close (`2:25 – 3:00`)
- **Show Browser -> `/app/audit` & `/app/overview`:** Refresh Overview metrics, inspect the `REQUEST_EXECUTED` audit JSON drawer, and close by noting that **Phase 48.2 local MCP integration** (mandatory OAuth preferred for ChatGPT Plus & Claude Free) is in progress, while remote MCP tool calls, Live voice compatibility, Developer 2's Spring Boot `backend/`, and physical ESP32/MQTT hardware remain pending/proposed.

---

## Part 2 — Backup Video Recording Plan (Pre-Recorded 1080p MP4 Fallback)

Record **one 1080p (`1920×1080`, 30 fps) MP4 video** (~5–6 minutes) ahead of viva day and store copies on both the local SSD and a USB drive.

### 1. Security & Environment Recording Rules
- **Path A vs. Path B Compliance:** Record live execution against **Path A** (pre-provisioned `AgentShield Demo Agent`) without registering another privileged demo agent; only use **Path B** in a separately approved isolated database if showing first-time agent registration is specifically requested. Never run database resets or wipe existing developer records.
- **Zero-Secret Screen Hygiene:** Never open `.env` files, echo `AGENT_API_KEY`, or display plaintext credentials on screen. If capturing Path B key creation, pause recording while updating `agent/.env`.
- **Clean Typography:** Terminal at `14–16 pt` monospace; browser at `100%` zoom.

### 2. Six-Chapter Shot List

| Chapter | Window Target | Content Captured | Key Narration |
| :--- | :--- | :--- | :--- |
| **1. Public Landing & Redirect Guard** | `0:00 – 0:45` | Landing page + direct `/app/overview` redirect to `/login` + `ADMIN` login | Hybrid Monochrome UI, memory-only JWT, verified redirect guard |
| **2. Existing Agent & Read-Only Policies** | `0:45 – 1:35` | `/app/agents` showing `AgentShield Demo Agent` (`ACTIVE`), `/app/policies`, `/app/playground` | One provisioned demo agent per DB; read-only policies; zero browser API keys |
| **3. Python CLI Auto & Block Paths** | `1:35 – 2:30` | `read-customers`, `update-report`, `draft-email`, `change-security-setting` | RFC 8785 SHA-256 hash; mandatory `BLOCK` (`riskScore: null`) |
| **4. Human Approval (`APPROVE` & `REJECT`)** | `2:30 – 4:05` | `send-bulk-email` (`APPROVE`) + `delete-file` (`REJECT` under `APPROVER` role) | RBAC isolation (`APPROVER`), `[REDACTED]` params, 15m TTL, atomic `EXECUTING` |
| **5. Overview, Audit & Responsive View** | `4:05 – 5:00` | `/app/overview` metrics/chart, `/app/audit` JSON drawer, `390px` mobile drawer | Non-mutually-exclusive counts, `null` risk excluded, mobile console |
| **6. Diagrams & Honest Scope Close** | `5:00 – 5:45` | `architecture.svg`, `deployment-architecture.svg`, `hardware-architecture.svg` | Codex Phase 48.1 (`65/65` tests, `36/36` Chromium); Phase 48.2 MCP & ESP32 status |
