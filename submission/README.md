# AgentShield Submission Package

**Proposed Project Title:**  
**AgentShield — A Model-Agnostic Security and Governance Framework for Autonomous AI Agents Across Digital and Physical Environments**

This folder contains the complete engineering submission, architecture, presentation, demonstration, deployment, budget, and verification documentation prepared in isolation inside `submission/`.

---

## Package Contents

| File | Purpose |
|---|---|
| [project-report.md](./project-report.md) | Full engineering project report (Abstract through Verified References) |
| [architecture.md](./architecture.md) | Detailed architectural specification covering implemented, in-progress, and proposed components |
| [architecture.svg](./architecture.svg) | Complete AgentShield + ChatGPT/Claude MCP architecture diagram |
| [governance-workflow.svg](./governance-workflow.svg) | 8-step governance engine, human approval, and atomic execution workflow |
| [deployment-architecture.svg](./deployment-architecture.svg) | Hybrid local, encrypted tunnel, and target Docker/HTTPS deployment diagram |
| [hardware-architecture.svg](./hardware-architecture.svg) | ESP32 + MQTT physical appliance governance and offline fire-safety diagram |
| [presentation-outline.md](./presentation-outline.md) | 15-slide presentation deck with full slide content, speaker notes, and diagram cues |
| [demo-script.md](./demo-script.md) | 10-minute end-to-end live demonstration script |
| [emergency-demo.md](./emergency-demo.md) | 3-minute condensed emergency demo + backup video recording plan |
| [viva-questions.md](./viva-questions.md) | 30 technical viva questions with verified answers |
| [deployment-plan.md](./deployment-plan.md) | Local, authenticated MCP, tunnel, HTTPS, and future Docker deployment plan |
| [budget.md](./budget.md) | Zero-additional-software expenditure breakdown + ₹1,200–2,500 hardware allowance |
| [testing-evidence.md](./testing-evidence.md) | Verified historical test results and placeholders for upcoming Phase 48.1 & MCP tests |
| [limitations.md](./limitations.md) | Honest scope boundaries, security caveats, and unverified integrations |
| [submission-checklist.md](./submission-checklist.md) | Final 48-hour readiness checklist |

---

## Current Verification & Ownership Snapshot

* **Implemented & Locally Verified in Checkout (`Codex Phase 48.1`):**
  * `frontend/`: React 19 + TypeScript + Vite 6 + Tailwind CSS v4 Hybrid Monochrome Console (`9` views; production build passed with `515.94 kB` bundle warning; ESLint passed; `11/11` frontend security tests passed; `36/36` Chromium browser assertions and independent redirect protection passed).
  * `mock-server/`: **Fastify 5.12.8** + Node SQLite loopback gateway implementing all 13 OpenAPI v0.2.1 operations (`33/33` automated tests passed).
  * `agent/`: Python 3.10+ standard-library CLI (`scenario_demo.py`, `20/20` unit tests + `1/1` isolated HTTP integration covering all six scenarios; total automated suite: `65/65` passed).
* **In Progress (`Phase 48.2` Immediate Submission Priority):**
  * Local Universal MCP Server adapter (`Phase 48.2` Codex track; security tests pending).
  * **ChatGPT Plus** (custom MCP form, `Server URL` / `Tunnel` options, auth choices: `OAuth`, `No authentication`, `OAuth or no authentication` confirmed visible) & **Claude Free** (custom connector URL form confirmed visible). **Preferred remote auth: mandatory OAuth.** Remote installation, OAuth exchange, tunnel eligibility, tool invocation, and Live voice compatibility remain **pending / unverified**.
* **Reserved / Unverified / Proposed:**
  * `backend/` (Spring Boot + Java 21 + PostgreSQL `agentshield_app`): reserved for Developer 2; **unavailable in current checkout** (only `.env.example` and `README.md` exist; Developer 2's unpublished progress is unverified).
  * `AI Integrations` frontend page (`/app/integrations`): designed in architecture/submission docs, **not implemented yet**.
  * Physical **ESP32 + MQTT** appliance controller and independent offline fire-safety circuit: **proposed hardware architecture / design requirement (not yet implemented)**.
