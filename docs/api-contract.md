# API Contract v0.2.1 — Proposed Shared Baseline (Pending Developer 2 Approval)

> **Status:** Proposed shared contract aligned with the 20-page Implementation Plan PDF and Phase 0 architecture decisions. **Pending Developer 2 review and explicit approval before parallel implementation.**
> **Machine-readable specification:** [openapi.yaml](./openapi.yaml) (OpenAPI 3.0.3). Both documents must stay strictly synchronized.

## 1. General Conventions

* **Base Path:** `/api` (Mock server: `http://localhost:8081/api`; Live Spring Boot backend: `http://localhost:8080/api`)
* **Encoding & Types:** JSON UTF-8, UUID v4 identifiers, UTC ISO-8601 timestamps ending in `Z` (fractional seconds optional).
* **Authentication:**
  * **Human Dashboard (`BearerAuth`):** `Authorization: Bearer <JWT>` obtained from `POST /api/auth/login`. Token is kept in memory on the frontend for MVP (re-login on refresh).
  * **AI Agent (`ApiKeyAuth`):** `X-API-Key: <agent_api_key>`. High-entropy key returned once at registration (`POST /api/agents`), hashed at rest, delivered only through the one-time ADMIN registration dialog.
* **Zero Client Trust:** The backend derives agent identity, permissions, resource sensitivity, risk score, risk factors, decision, and approval state exclusively from authenticated credentials and backend records. On an action proposal, spoofed identity fields (`agentId`, `agentCode`), client-supplied `riskScore`, `resourceSensitivity`, `decision`, `status`, or unexpected parameters are **rejected with HTTP `400`** (`additionalProperties: false`).
* **Pagination & Filtering:** List endpoints return `{ "items": [...], "total": <integer> }`. Optional query parameters: `page` (0-based, default `0`), `size` (default `20`, max `100`), `status`, `decision`, `search` (plus endpoint-specific filters documented in OpenAPI).
* **Error body:** A non-success response contains `code`, `message` and an optional, nullable `requestId`. See OpenAPI for the errors declared by each operation.

| HTTP | Meaning |
|---|---|
| 200 | A completed execution attempt has a recorded EXECUTED or FAILED outcome. Read the status. |
| 201 | A valid proposal was recorded, including BLOCK / BLOCKED on a permission or policy denial. |
| 400 | Malformed JSON, invalid schema, unsupported action/resource mapping, or spoofed or unexpected fields. |
| 401 | Missing, invalid or expired credentials. |
| 403 | Authenticated caller lacks endpoint authorization, current execution permission or resource ownership. |
| 404 | The addressed record does not exist after endpoint authorization. An existing foreign request returns 403. |
| 409 | Invalid lifecycle transition, competing approval, premature execution or duplicate execution. |
| 410 | Approval has expired. |
| 500 | An unexpected internal failure prevents a reliable normal response. Never retry execution automatically. |

* **Mock vs. Live Parity:** `mock-server/` and `backend/` must implement identical JSON shapes, status codes, and validation rules. Live mode must never silently fall back to mock mode.

---

## 2. Enums & Canonical Mappings

* **User Roles (`UserRole`):** `ADMIN`, `APPROVER`
  * `ADMIN`: Manage agents, view all requests, view pending requests, approve/reject requests, view audit logs, view dashboard stats, view read-only policies.
  * `APPROVER`: View pending requests (`GET /requests/pending`) and approve/reject pending requests (`POST /approvals/{requestId}/decision`).
* **Agent Status (`AgentStatus`):** `ACTIVE`, `DISABLED`
* **Decision (`Decision`):** `ALLOW`, `BLOCK`, `HUMAN_APPROVAL`
* **Request Lifecycle Status (`RequestStatus`):** `BLOCKED`, `ALLOWED`, `PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`, `EXECUTING`, `EXECUTED`, `FAILED`
* **Resource Sensitivity (`Sensitivity`):** `PUBLIC`, `INTERNAL`, `CONFIDENTIAL`, `RESTRICTED` (server-side only; never client-supplied)
* **Policy Effect (`PolicyEffect`):** `BLOCK`, `REQUIRE_APPROVAL`, `ALLOW_WITH_LOG`

### Canonical Action → Resource → Sandbox Effect Mapping

| Action (`action`) | Canonical Resource (`resource`) | Execution `effectType` | Demo Base Risk | MVP Expected Decision (with demo seed) |
|---|---|---|---|---|
| `READ_CUSTOMERS` | `customers-db` | `SANDBOX_DB_READ` | 65 | `ALLOW` (with `ALLOW_WITH_LOG` policy + permission) |
| `UPDATE_REPORT` | `quarterly-report` | `SANDBOX_FILE_WRITE` | 35 | `ALLOW` (with `ALLOW_WITH_LOG` policy + permission) |
| `DRAFT_EMAIL` | `mail-drafts` | `SANDBOX_EMAIL_DRAFT` | 5 | `ALLOW` (low risk `0–29` + permission) |
| `SEND_BULK_EMAIL` | `bulk-mailer` | `SANDBOX_OUTBOX_SEND` | 75 | `HUMAN_APPROVAL` (`REQUIRE_APPROVAL` / high risk) |
| `DELETE_FILE` | `archive-files` | `SANDBOX_FILE_DELETE` | 90 | `HUMAN_APPROVAL` (demo: rejected by admin → nothing runs) |
| `CHANGE_SECURITY_SETTING` | `security-config` | `SANDBOX_CONFIG_UPDATE` | 95 | `BLOCK` (`BLOCK` policy overrides score) |

* **Risk Thresholds (Backend Configurable):** `0–29` low, `30–69` medium, `70–100` high. (Scores are illustrative starting values, not calibrated.)
* **Strict Parameter Validation:** Unknown actions, mismatched `action`/`resource` pairs, and unexpected keys in `params` are rejected with `400`. All sandbox tools operate exclusively on synthetic data in `demo-data/` or synthetic DB tables (no real emails, arbitrary shell, external network calls, or path traversal).

---

## 3. Endpoints (13 MVP Endpoints)

| Method & Path | Auth / Role | Input | Output (`200` / `201`) |
|---|---|---|---|
| `POST /auth/login` | Public | `{email, password}` | `{token, expiresAt, user: {id, email, role}}` |
| `POST /agents` | `ADMIN` (JWT) | `{name}` | `201`: `{id, agentCode, name, status, apiKey}` (`apiKey` shown once) |
| `GET /agents` | `ADMIN` (JWT) | Query: `page, size, status, search` | `{items: Agent[], total}` |
| `PATCH /agents/{id}/status` | `ADMIN` (JWT) | `{status: ACTIVE \| DISABLED}` | `Agent` |
| `POST /requests` | Agent (`X-API-Key`) | `{action, resource, params, reason}` | `201`: `Request` |
| `GET /requests/{id}/status` | Owning Agent (`X-API-Key`) | None | `Request` |
| `GET /requests` | `ADMIN` (JWT) | Query: `page, size, status, decision, search` | `{items: Request[], total}` |
| `GET /requests/pending` | `ADMIN` \| `APPROVER` (JWT) | Query: `page, size, search` | `{items: Request[], total}` |
| `POST /approvals/{requestId}/decision` | `ADMIN` \| `APPROVER` (JWT) | `{decision: APPROVE \| REJECT, comment}` | `Request` |
| `POST /executions` | Owning Agent (`X-API-Key`) | `{requestId}` **only** | `ExecutionResponse` |
| `GET /audit` | `ADMIN` (JWT) | Query: `page, size, requestId, eventType, search` | `{items: AuditEvent[], total}` |
| `GET /dashboard/stats` | `ADMIN` (JWT) | None | `{totalRequests, allowed, blocked, pending, executed, riskDistribution: {low, medium, high}}` |
| `GET /policies` | `ADMIN` (JWT) | None | `{items: Policy[], total}` |

---

## 4. Core Schemas

### `Agent`
`{ id, agentCode, name, status }` (plus `apiKey` only in `201` response of `POST /agents`).

### `Request`
```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "agentId": "22222222-2222-4222-8222-222222222222",
  "agentCode": "AGENT001",
  "agentName": "Operations Assistant",
  "action": "SEND_BULK_EMAIL",
  "resource": "bulk-mailer",
  "params": {},
  "reason": "Send synthetic promo campaign",
  "decision": "HUMAN_APPROVAL",
  "status": "PENDING",
  "riskScore": 75,
  "riskFactors": ["External bulk communication (+75)"],
  "explanation": "Bulk external communication requires human approval.",
  "createdAt": "2026-12-10T12:00:00Z",
  "expiresAt": "2026-12-10T12:15:00Z"
}
```
* `agentCode` and `agentName` are optional read-only display fields derived from backend agent records—never accepted from clients.
* `riskScore` is nullable for early deny (e.g., disabled agent or missing permission).
* `expiresAt` is nullable for non-approval decisions (`ALLOW`, `BLOCK`).
* List and detail responses redact sensitive parameter values where applicable.

### `ExecutionResponse` (`POST /executions`)
* Request body accepts **`{ "requestId": "<uuid>" }` ONLY**. The gateway loads and verifies the stored request, canonical SHA-256 hash, owning agent, current permissions/policies, and approval expiry (default 15 minutes), atomically claims `EXECUTING`, and executes the stored action/resource/params once.
```json
{
  "executionId": "44444444-4444-4444-8444-444444444444",
  "requestId": "33333333-3333-4333-8333-333333333333",
  "status": "EXECUTED",
  "executedAt": "2026-12-10T12:05:00Z",
  "result": {
    "summary": "Recorded 250 synthetic recipients in sandbox outbox (simulated).",
    "effectType": "SANDBOX_OUTBOX_SEND",
    "simulated": true
  }
}
```
* HTTP `200` means an attempt has a recorded outcome. `EXECUTED` requires exactly `executionId`, `requestId`, `status`, `executedAt`, and `result` with `summary`, `effectType`, `simulated`. `FAILED` requires the same four identifying/status/time fields and `error` instead of `result`. Both clients inspect `status` before announcing success. Unexpected failures that prevent a reliable normal outcome use `500`. A transport failure or `500` leaves the outcome uncertain. Never retry execution automatically. Check the original ID.
* When execution fails (`status: "FAILED"`), `error` provides structured non-sensitive failure details (`{ "code": "SANDBOX_TOOL_ERROR", "message": "...", "retryable": false }`) and no silent retry is performed.

### `AuditEvent`
`{ id, requestId (nullable), eventType, actor, details, createdAt }` (append-only; sensitive parameters redacted).

### `Policy`
`{ id, name, actionType, minSensitivity, effect, enabled }` (read-only in MVP).

---

## 5. Playground Scope Rule
* **Mock mode:** Interactive synthetic scenarios (`ALLOW`, `BLOCK`, `HUMAN_APPROVAL`) through `mock-server/`.
* **Live MVP mode:** Read-only / submission disabled in browser; live demo actions run from the Python terminal (`agent/scenario_demo.py`) using the owning agent’s private key.

## Registration, decisions and integrity

An authenticated ADMIN receives the new agent key once in the successful registration dialog. Generate it with a cryptographically secure random generator and keep only a secure verification digest in the backend. Send `Cache-Control: no-store`. Provide a Copy action in that dialog with a warning that the clipboard can be read or retained by other software. Clear the dialog and all in-memory copies on close, navigation or logout. Exclude the key from persistent frontend state, localStorage, sessionStorage, cookies, caches, React source, VITE variables, logs, analytics, audit events and errors. Listings and later responses omit it. There is no retrieval endpoint. Transfer it privately to the Python agent’s ignored `agent/.env`. The live Playground stays read-only.

Authenticate before disclosing records. An invalid credential returns `401`. An authenticated caller lacking the endpoint role receives `403` before lookup. For owner-scoped operations, an existing foreign request returns `403` and an absent ID returns `404`. A well-formed proposal from a recognized agent that is disabled, lacks the action permission or hits a blocking policy is recorded as `201` with `BLOCK` / `BLOCKED`. Malformed input, spoofed fields and unsupported mappings return `400`. Current authorization failures during execution return `403`. A conflicting state, premature or duplicate execution returns `409`, and an expired approval returns `410`. Polling returns the current request, including `EXPIRED`, with `200`.

The [integrity and recovery procedure](architecture.md) defines canonical bytes, hash vectors, atomic claims and crash reconciliation. The [demo fixture specification](demo-provisioning.md) binds both implementations. Field limits and per-action parameter schemas are defined in [OpenAPI](openapi.yaml).
