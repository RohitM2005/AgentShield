# AgentShield — Testing Evidence & Verification Log

> **Integrity Rule:** Every entry below separates **Verified Historical Baselines** and the **Codex Phase 48.1 Regression Report** from **`[PENDING]` Verification Placeholders** awaiting Phase 48.2 MCP completion, actual ChatGPT/Claude demonstrations, Spring Boot delivery, ESP32 hardware tests, and final screenshots. **Automated test counts (`65/65`) and Chromium browser assertions (`36/36`) are reported strictly separately.**

---

## 1. Summary Matrix

| Area | Scope Covered | Latest Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **OpenAPI Specification** | `docs/openapi.yaml` (`v0.2.1`, `13` endpoints) | `@redocly/cli@2.89.0`: **0 errors**, 3 warnings | **Verified** |
| **Mock Server (`Codex Phase 48.1`)** | All `13` operations, RBAC, hashing, atomic execution, risk & audit | **33/33 automated tests passed** | **Verified (Phase 48.1)** |
| **Python Unit Tests (`Codex Phase 48.1`)** | CLI client, polling/resume, validation, error handling | **20/20 automated tests passed** | **Verified (Phase 48.1)** |
| **Frontend Security Tests (`Codex Phase 48.1`)** | `frontend/tests/` security suite (`JWT` memory-only, non-fallback, guards) | **11/11 automated tests passed** | **Verified (Phase 48.1)** |
| **Isolated HTTP Integration (`Codex Phase 48.1`)** | Live Python CLI <-> Fastify mock across all 6 canonical scenarios | **1/1 automated integration test passed** | **Verified (Phase 48.1)** |
| **Total Automated Test Cases (`Codex Phase 48.1`)** | Sum of `33 + 20 + 11 + 1` automated test cases | **65/65 automated test cases passed** | **Verified (Phase 48.1)** |
| **Chromium Browser Assertions (`Codex Phase 48.1`)** | End-to-end rendered UI & security flow checks *(tracked separately from 65/65)* | **36/36 Chromium assertions passed** | **Verified (Phase 48.1)** |
| **Frontend Production Build (`Codex Phase 48.1`)** | TypeScript + Vite bundle | **Passed** *(remaining Vite chunk size warning: `515.94 kB`)* | **Verified (Phase 48.1)** |
| **Frontend Lint (`Codex Phase 48.1`)** | ESLint static rules across `frontend/` | **Passed** | **Verified (Phase 48.1)** |
| **Independent Redirect Protection (`Codex Phase 48.1`)** | Direct unauthenticated / unauthorized URL route redirect check in browser | **Passed** | **Verified (Phase 48.1)** |
| **Phase 48.2 Local MCP Server & Security Tests** | Local MCP adapter implementation & security test suite (Codex track) | Implementation in progress | **`[PENDING]`** |
| **Actual ChatGPT Plus Remote MCP Demo** | Remote install, mandatory OAuth, tunnel, tool invocation, Live voice | Account UI confirmed; live execution unverified | **`[PENDING]`** |
| **Actual Claude Free Remote MCP Demo** | Custom connector install, mandatory OAuth, tool invocation | Account UI confirmed; live execution unverified | **`[PENDING]`** |
| **Spring Boot & PostgreSQL Integration (`backend/`)** | Java 21 / Spring Boot contract conformance | `backend/` contains placeholders only in checkout | **`[PENDING]`** |
| **ESP32 / MQTT Hardware & Offline Fire Safety** | Physical relays & proposed offline fire cutoff bench test | Proposed design / hardware unbuilt | **`[PENDING]`** |
| **Final Live & Console Screenshots** | Verified post-Phase 48.2 captured screenshots | Placeholder retained for submission deck/report | **`[PENDING]`** |

---

## 2. Codex Phase 48.1 Regression Verification Details

*Reported per Codex Phase 48.1 verification summary:*
1. **Automated Test Suite Total (`65/65` passed):**
   - `mock-server` (`Fastify 5.12.8`): **`33/33`** passed.
   - `agent` Python unit suite: **`20/20`** passed.
   - `frontend` security suite: **`11/11`** passed.
   - Isolated HTTP integration covering all six canonical scenarios (`read-customers`, `update-report`, `draft-email`, `send-bulk-email`, `delete-file`, `change-security-setting`): **`1/1`** passed.
2. **Browser Verification (Reported Separately — Do Not Merge into Automated Test Count):**
   - Chromium browser assertions: **`36/36`** passed.
   - Independent browser redirect protection verification: **Passed**.
3. **Frontend Static Verification:**
   - Frontend production build: **Passed**, with one non-blocking Vite chunk warning reported (`515.94 kB`).
   - Frontend lint: **Passed**.

---

## 3. Earlier Historical Baselines (Preserved Context)

- **OpenAPI Spec (`Phase 0.1`):** `npx --yes @redocly/cli@2.89.0 lint docs/openapi.yaml` -> `0` errors, `3` non-blocking warnings.
- **Mock Server `M4` Verification Log (`mock-server/M4-verification.md`):** Isolated 6-scenario dashboard count snapshot observed `totalRequests: 6, allowed: 3, blocked: 1, pending: 0, executed: 4` and `riskDistribution: { low: 1, medium: 2, high: 2 }` (`CHANGE_SECURITY_SETTING` -> `riskScore: null` excluded). Known dev mock caveats recorded: free-text `reason`/`comment` persistence discipline, no rate limiter in mock, cleartext loopback HTTP only.
- **Python Environment Coverage (`M5`):** Unit tests confirmed across both Python `3.10.11` and `3.14.2` using standard library only.

---

## 4. `[PENDING]` Verification & Evidence Placeholders

*Update the blocks below strictly after Codex completes Phase 48.2 and live validation runs. Never mark pending checks as passed.*

### 4.1 Phase 48.2 — Local MCP Implementation & Security Results (`[PENDING]`)
- **Scope:** Local MCP adapter (`tools/list`, `tools/call`, external auth isolated from internal `X-API-Key`, schema validation, replay protection).
- **Status:** `[PENDING — Codex currently implementing Phase 48.2]`
- **Observed Test Command & Output:** `[PENDING]`

### 4.2 Actual ChatGPT Plus Demonstration (`[PENDING]`)
- **Confirmed Pre-Check:** Custom MCP configuration form visible; `Server URL` and `Tunnel` options visible; authentication options visible (`OAuth`, `No authentication`, `OAuth or no authentication`); **Preferred remote auth: mandatory OAuth**.
- **Pending Live Checks:** Remote install, mandatory OAuth exchange, tunnel eligibility, tool invocation, Live voice compatibility.
- **Recorded Result / Session Date:** `[PENDING]`

### 4.3 Actual Claude Free Demonstration (`[PENDING]`)
- **Confirmed Pre-Check:** Custom connector URL configuration form visible; **Preferred remote auth: mandatory OAuth**.
- **Pending Live Checks:** Custom connector install, mandatory OAuth exchange, live governed tool invocation.
- **Recorded Result / Session Date:** `[PENDING]`

### 4.4 Spring Boot & PostgreSQL Integration (`[PENDING]`)
- **Status:** `backend/` unavailable in current checkout (reserved for Developer 2).
- **Contract Parity & `VITE_API_MODE=live` Check:** `[PENDING]`

### 4.5 ESP32 Hardware & Proposed Offline Fire Safety Results (`[PENDING]`)
- **Scope:** Relay 1 lighting (`ALLOW`), Relay 2 restricted appliance (`HUMAN_APPROVAL`), blocked safety override (`BLOCK`), and proposed independent offline fire-safety cutoff circuit.
- **Recorded Bench Result:** `[PENDING — hardware not yet procured or wired]`

### 4.6 Final Screenshots Archive (`[PENDING]`)
- **Planned Captures:** Overview stats + Risk Distribution, Action Requests drawer, Approval Center `APPROVE`/`REJECT` audit match, mobile `390px` view, and MCP tool invocation trace (once verified).
- **Capture Files:** `[PENDING]`
