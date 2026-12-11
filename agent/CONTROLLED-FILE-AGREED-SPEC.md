# Phase 48.8A — Agreed Controlled-File Governance & Executor Specification

**Status:** Approved interface specification for parallel implementation (Spring Boot backend + frontend controls by Gemini; Windows private-pipe worker + MCP integration by Codex).

---

## 1. Architectural Boundaries & Mandatory Guarantees

1. **Preserve existing MVP surface:**
   - Migrations `V1`–`V4` (`users`, `agents`, `agent_permissions`, `audit_events`, `governance_requests`, `execution_claims`, `sandbox_*`) and the six canonical scenarios (`READ_CUSTOMERS`, `UPDATE_REPORT`, `DRAFT_EMAIL`, `SEND_BULK_EMAIL`, `DELETE_FILE`, `CHANGE_SECURITY_SETTING`) remain untouched.
   - Existing `/api/requests`, `/api/requests/pending`, `/api/approvals/{requestId}/decision`, `/api/executions`, `/api/dashboard/stats`, and OpenAPI v0.2.1 schemas remain unchanged.
2. **Dedicated namespace & migration:**
   - All controlled-file endpoints live under `/api/controlled-files/**`.
   - All additive tables live in `V5__create_controlled_file_governance.sql`.
3. **Scoped permissions & canonical resource IDs:**
   - Public actions and `agent_permissions.action` values: `FILE_READ`, `FILE_UPDATE`, `FILE_DELETE`.
   - Public resource IDs and `agent_permissions.resource_id` values: `synthetic-file:report`, `synthetic-file:archive`.
   - Spring Boot maps `FILE_READ` -> `READ`, `FILE_UPDATE` -> `UPDATE`, `FILE_DELETE` -> `DELETE`, and `synthetic-file:report` -> `report`, `synthetic-file:archive` -> `archive` when issuing Protocol v1 worker frames.
   - Every controlled-file operation requires `HUMAN_APPROVAL` (decision is always `HUMAN_APPROVAL`).
4. **Private-pipe Windows worker boundary:**
   - Spring Boot spawns **one** fixed Windows worker process via `ProcessBuilder` with an explicit Python executable and fixed script path (no shell).
   - Communication uses line-delimited (`\n`) UTF-8 JSON frames over inherited private `stdin`/`stdout` pipes (`<= 16384` bytes per frame).
   - The worker opens **no** network listener and receives **no** agent API keys, reviewer JWTs, database credentials, or approval capability.
   - Spring Boot dispatches an `Execute` frame **only after** the database claim transaction commits (`TransactionSynchronization.afterCommit`).
5. **No agent receipt or manual revision overrides:**
   - Ordinary `AGENT` credentials (`X-API-Key`) can **never** submit execution receipts or reconcile claims over HTTP.
   - Receipts are accepted only from the trusted private worker `stdout` pipe.
   - Reconciliation requires live worker `Receipt lookup` evidence; administrators cannot assert an arbitrary revision to resolve an `UNCERTAIN` claim. Unrecoverable sandboxes require `ADMIN` sandbox retirement.
6. **Per-fixture serialization & fail-closed reservation:**
   - All operations (`FILE_READ`, `FILE_UPDATE`, `FILE_DELETE`) are serialized per `(sandbox_instance_id, fixture_id)` using `controlled_file_fixtures.reserved_execution_id` locked under `SELECT ... FOR UPDATE`.
   - Failed claims release `reserved_execution_id` **only** when the worker returns `outcome = "NOT_APPLIED"` (proving zero filesystem effect).
   - `UNCERTAIN` receipts, pipe timeouts, receipt loss without live worker confirmation, or worker exits preserve `status = 'UNCERTAIN'` on `controlled_file_executions`, retain `reserved_execution_id`, and keep `controlled_file_requests.status = 'EXECUTING'` until live `Receipt lookup` resolves it or an `ADMIN` retires the sandbox.

---

## 2. Protocol v1 — Private-Pipe JSON Frames

All frames are single-line UTF-8 JSON objects terminated by `\n`. Both sides reject unknown fields, unknown `type`, non-`1` `protocolVersion`, malformed UUIDs, negative revisions, and non-UTC ISO-8601 timestamps. Frames contain **no file contents, paths, caller-supplied bytes, commands, or credentials**.

### 2.1 `worker_ready` (Worker `stdout` -> Spring Boot, emitted once on startup)
```json
{
  "type": "worker_ready",
  "protocolVersion": 1,
  "workerInstanceId": "11111111-1111-4111-8111-111111111111",
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "fixtures": {
    "report": { "present": true, "revision": 0 },
    "archive": { "present": true, "revision": 0 }
  }
}
```
- `fixtures` must contain **exact keys** `"report"` and `"archive"`.
- `revision` is a non-negative integer (`>= 0`).

### 2.2 `execute` (Spring Boot `stdin` -> Worker, post-commit only)
```json
{
  "type": "execute",
  "protocolVersion": 1,
  "executionId": "33333333-3333-4333-8333-333333333333",
  "requestId": "44444444-4444-4444-8444-444444444444",
  "agentId": "55555555-5555-4555-8555-555555555555",
  "approvedProposalHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "operation": "UPDATE",
  "fixtureId": "report",
  "expectedRevision": 0,
  "expiresAt": "2026-12-12T01:00:00Z"
}
```
- `operation`: `"READ"` | `"UPDATE"` | `"DELETE"`.
- `fixtureId`: `"report"` | `"archive"`.
- `approvedProposalHash`: 64-char lowercase hex SHA-256 computed with `CanonicalRequestHasher` over the immutable proposal object:
  ```json
  {
    "action": "FILE_UPDATE",
    "agentId": "<agent-uuid>",
    "expectedRevision": 0,
    "fixtureId": "report",
    "requestId": "<request-uuid>",
    "resourceId": "synthetic-file:report",
    "sandboxInstanceId": "<sandbox-uuid>"
  }
  ```
- Worker behavior:
  1. Verify `protocolVersion == 1`, valid UUIDs, `sandboxInstanceId` matches the running worker sandbox, and all required fields.
  2. Atomically check/consume `executionId` under the worker's lock before any file I/O (duplicate delivery of the same `executionId` returns the stored `receipt` or `lookup_status: IN_PROGRESS` with zero second effect).
  3. Recheck `expiresAt > now_utc`, fixture existence (`present`), and `current_revision == expectedRevision` immediately before I/O; enforce `OPEN_REPARSE_POINT`, single-link, non-junction/symlink handle checks.
  4. Apply revision transitions (`READ` preserves revision; successful `UPDATE` or `DELETE` increments revision by exactly `+1` once).

### 2.3 `receipt` (Worker `stdout` -> Spring Boot)
```json
{
  "type": "receipt",
  "protocolVersion": 1,
  "executionId": "33333333-3333-4333-8333-333333333333",
  "requestId": "44444444-4444-4444-8444-444444444444",
  "approvedProposalHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "operation": "UPDATE",
  "fixtureId": "report",
  "beforeRevision": 0,
  "afterRevision": 1,
  "outcome": "APPLIED",
  "completedAt": "2026-12-12T00:15:01Z",
  "reasonCode": "OPERATION_APPLIED"
}
```
- `outcome`: `"APPLIED"` | `"NOT_APPLIED"` | `"UNCERTAIN"`.
  - `APPLIED`: operation succeeded and effect verified. `READ` -> `beforeRevision == afterRevision == expectedRevision`; `UPDATE`/`DELETE` -> `beforeRevision == expectedRevision` and `afterRevision == expectedRevision + 1`.
  - `NOT_APPLIED`: worker proved zero filesystem effect occurred (`beforeRevision` / `afterRevision` may be integers equal to pre-operation revision or `null` when unknown before lookup).
  - `UNCERTAIN`: partial/unknown filesystem effect cannot be ruled out (`afterRevision` may be `null`).
- `reasonCode`: bounded uppercase identifier matching `^[A-Z0-9_]{2,64}$`.

### 2.4 `receipt_lookup` & `lookup_status` (Lost Receipt Recovery on Live Worker)
Request (`Spring Boot stdin -> Worker`):
```json
{
  "type": "receipt_lookup",
  "protocolVersion": 1,
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "executionId": "33333333-3333-4333-8333-333333333333"
}
```
Reply (`Worker stdout -> Spring Boot`):
- Either the stored `receipt` frame (`type: "receipt"`), **OR**:
```json
{
  "type": "lookup_status",
  "protocolVersion": 1,
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "executionId": "33333333-3333-4333-8333-333333333333",
  "status": "IN_PROGRESS"
}
```
- `status`: `"IN_PROGRESS"` | `"UNKNOWN"`. Performs zero filesystem I/O.

---

## 3. V5 Database Schema (`V5__create_controlled_file_governance.sql`)

```sql
CREATE TABLE controlled_file_sandboxes (
    sandbox_instance_id UUID PRIMARY KEY,
    worker_instance_id UUID NOT NULL,
    status VARCHAR(16) NOT NULL,
    retired_reason VARCHAR(500),
    retired_by UUID REFERENCES users(id),
    retired_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_cf_sandboxes_status CHECK (status IN ('ACTIVE', 'RETIRED'))
);

CREATE TABLE controlled_file_fixtures (
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    fixture_id VARCHAR(16) NOT NULL,
    current_revision INTEGER NOT NULL DEFAULT 0,
    present BOOLEAN NOT NULL DEFAULT TRUE,
    reserved_execution_id UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (sandbox_instance_id, fixture_id),
    CONSTRAINT ck_cf_fixtures_id CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_fixtures_revision CHECK (current_revision >= 0)
);

CREATE TABLE controlled_file_requests (
    id UUID PRIMARY KEY,
    agent_id UUID NOT NULL REFERENCES agents(id),
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    action VARCHAR(16) NOT NULL,
    resource_id VARCHAR(64) NOT NULL,
    fixture_id VARCHAR(16) NOT NULL,
    expected_revision INTEGER NOT NULL,
    reason VARCHAR(300) NOT NULL,
    decision VARCHAR(32) NOT NULL DEFAULT 'HUMAN_APPROVAL',
    status VARCHAR(32) NOT NULL,
    canonical_hash VARCHAR(64) NOT NULL,
    approved_request_hash VARCHAR(64),
    reviewer_id UUID REFERENCES users(id),
    review_comment VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_cf_requests_action CHECK (action IN ('FILE_READ', 'FILE_UPDATE', 'FILE_DELETE')),
    CONSTRAINT ck_cf_requests_resource CHECK (resource_id IN ('synthetic-file:report', 'synthetic-file:archive')),
    CONSTRAINT ck_cf_requests_fixture CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_requests_expected_rev CHECK (expected_revision >= 0),
    CONSTRAINT ck_cf_requests_decision CHECK (decision = 'HUMAN_APPROVAL'),
    CONSTRAINT ck_cf_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED')),
    CONSTRAINT fk_cf_requests_fixture FOREIGN KEY (sandbox_instance_id, fixture_id) REFERENCES controlled_file_fixtures(sandbox_instance_id, fixture_id)
);

CREATE TABLE controlled_file_executions (
    execution_id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES controlled_file_requests(id),
    agent_id UUID NOT NULL REFERENCES agents(id),
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    operation VARCHAR(16) NOT NULL,
    fixture_id VARCHAR(16) NOT NULL,
    expected_revision INTEGER NOT NULL,
    approved_proposal_hash VARCHAR(64) NOT NULL,
    claim_expires_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(16) NOT NULL,
    receipt_outcome VARCHAR(16),
    before_revision INTEGER,
    after_revision INTEGER,
    reason_code VARCHAR(64),
    receipt_completed_at TIMESTAMPTZ,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reconciled_at TIMESTAMPTZ,
    CONSTRAINT ck_cf_exec_op CHECK (operation IN ('READ', 'UPDATE', 'DELETE')),
    CONSTRAINT ck_cf_exec_fixture CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_exec_expected_rev CHECK (expected_revision >= 0),
    CONSTRAINT ck_cf_exec_status CHECK (status IN ('EXECUTING', 'EXECUTED', 'FAILED', 'UNCERTAIN')),
    CONSTRAINT ck_cf_exec_outcome CHECK (receipt_outcome IS NULL OR receipt_outcome IN ('APPLIED', 'NOT_APPLIED', 'UNCERTAIN')),
    CONSTRAINT fk_cf_exec_fixture FOREIGN KEY (sandbox_instance_id, fixture_id) REFERENCES controlled_file_fixtures(sandbox_instance_id, fixture_id)
);

CREATE INDEX idx_cf_requests_status_created ON controlled_file_requests (status, created_at DESC, id DESC);
CREATE INDEX idx_cf_requests_agent_created ON controlled_file_requests (agent_id, created_at DESC);
```

---

## 4. Revision & State Transitions

1. **Proposal (`POST /api/controlled-files/requests` — `ROLE_AGENT`):**
   - Body: `{ "action": "FILE_READ|FILE_UPDATE|FILE_DELETE", "resourceId": "synthetic-file:report|synthetic-file:archive", "sandboxInstanceId": "<uuid>", "expectedRevision": 0, "reason": "..." }` (strict JSON, no unknown properties).
   - Must match mapping: `synthetic-file:report` <-> `report`, `synthetic-file:archive` <-> `archive`.
   - Checks `agent.status == 'ACTIVE'`, `agent_permissions` contains `(agentId, action, resourceId)`, `sandbox.status == 'ACTIVE'`, `fixture.present == true`, `fixture.reserved_execution_id IS NULL`, and `fixture.current_revision == expectedRevision`.
   - Creates `controlled_file_requests` with `decision = 'HUMAN_APPROVAL'`, `status = 'PENDING'`, `expires_at = now + approvalTtl` (default 600s), and `canonical_hash`.
   - Audits `CONTROLLED_FILE_REQUEST_CREATED` (`entity_type = 'CONTROLLED_FILE'`, `entity_id = requestId`).
   - Returns HTTP `201` with the `ControlledFileRequestResponse` JSON.

2. **Human Decision (`POST /api/controlled-files/approvals/{requestId}/decision` — `ROLE_ADMIN`, `ROLE_APPROVER`):**
   - Body: `{ "decision": "APPROVE" | "REJECT", "comment": "..." }` (`comment` length `2..500`, strict JSON).
   - Locks request row, checks `PENDING` and non-expired (expires stale row as `EXPIRED` and returns `409 Conflict`).
   - On `APPROVE`: checks agent `ACTIVE`, permission still exists, sandbox `ACTIVE`, sets `status = 'APPROVED'`, `approved_request_hash = canonical_hash`, `reviewer_id`, `review_comment`, `decided_at`, audits `CONTROLLED_FILE_APPROVAL_GRANTED`.
   - On `REJECT`: sets `status = 'REJECTED'`, `reviewer_id`, `review_comment`, `decided_at`, audits `CONTROLLED_FILE_APPROVAL_REJECTED`.

3. **Atomic Execution Claim + Post-Commit Dispatch (`POST /api/controlled-files/executions/claim` — `ROLE_AGENT`):**
   - Body: `{ "requestId": "<uuid>" }` (strict JSON).
   - Inside one `@Transactional` boundary:
     - Lock request (`FOR UPDATE`): verify `request.agent_id == callerAgentId`, `agent.status == 'ACTIVE'`, current `agent_permissions` still holds `(agentId, action, resourceId)`.
     - Verify `decision == 'HUMAN_APPROVAL'`, `status == 'APPROVED'`, `reviewer_id != null`, `expires_at.isAfter(now)`, and `canonical_hash.equals(approved_request_hash)`.
     - Lock `controlled_file_sandboxes` (`status == 'ACTIVE'`) and `controlled_file_fixtures` (`FOR UPDATE`): verify `reserved_execution_id IS NULL`, `present == true`, and `current_revision == expected_revision`.
     - Update request `status = 'EXECUTING'`, insert `controlled_file_executions` (`status = 'EXECUTING'`, `claim_expires_at = min(now + claimTtl, expires_at)`), set `controlled_file_fixtures.reserved_execution_id = execution_id`, insert `CONTROLLED_FILE_EXECUTION_CLAIMED`.
   - **After commit only:** send `execute` frame over the live worker pipe and await `receipt` up to bounded timeout.
   - Apply verified `receipt` in a conditional DB transaction (`WHERE execution_id = ? AND status IN ('EXECUTING', 'UNCERTAIN')`):
     - `APPLIED`: `execution.status = 'EXECUTED'`, `request.status = 'EXECUTED'`, `fixture.current_revision = afterRevision`, `fixture.present = (operation != 'DELETE')`, `fixture.reserved_execution_id = NULL`, audit `CONTROLLED_FILE_EXECUTED`.
     - `NOT_APPLIED`: `execution.status = 'FAILED'`, `request.status = 'FAILED'`, `fixture.reserved_execution_id = NULL` (revision preserved), audit `CONTROLLED_FILE_FAILED`.
     - `UNCERTAIN` or pipe timeout/error/exit: `execution.status = 'UNCERTAIN'`, `execution.receipt_outcome = 'UNCERTAIN'`, **`request.status` stays `'EXECUTING'`**, **`fixture.reserved_execution_id` stays locked**, audit `CONTROLLED_FILE_EXECUTION_UNCERTAIN`.
   - Returns `ControlledFileRequestResponse` (including correlated `execution` details; never file contents).

4. **Trusted Reconciliation (`POST /api/controlled-files/executions/{executionId}/reconcile` — `ROLE_ADMIN`) & Sandbox Retirement (`POST /api/controlled-files/sandboxes/{sandboxInstanceId}/retire` — `ROLE_ADMIN`):**
   - `/reconcile` takes **no request body** (rejects any caller-supplied revision or outcome). Queries live original worker via `receipt_lookup`. Only a matching `APPLIED` or `NOT_APPLIED` `receipt` resolves the claim and releases `reserved_execution_id`. `IN_PROGRESS` or `UNKNOWN` leaves `UNCERTAIN`/`EXECUTING` and the fixture reservation intact.
   - `/retire` accepts `{ "reason": "..." }` (`2..500` chars), marks `controlled_file_sandboxes.status = 'RETIRED'`, records `retired_by` + `retired_at` + `CONTROLLED_FILE_SANDBOX_RETIRED` audit event, allowing a fresh worker/sandbox instance to be initialized for future requests without falsifying unresolved outcomes.

---

## 5. Additional API Routes & Security Matrix

- `GET /api/controlled-files/sandbox` (`ROLE_AGENT`, `ROLE_ADMIN`, `ROLE_APPROVER`) -> active sandbox + fixture states (`sandboxInstanceId`, `status`, `fixtures: [{ fixtureId, resourceId, present, currentRevision, reserved, reservedExecutionId }]`).
- `GET /api/controlled-files/requests/pending` (`ROLE_ADMIN`, `ROLE_APPROVER`, query `page`, `size`, `search`) -> `{ items, total }` of pending `ControlledFileRequestResponse`.
- `GET /api/controlled-files/requests` (`ROLE_ADMIN`, query `page`, `size`, `status`, `action`, `search`) -> `{ items, total }`.
- `GET /api/controlled-files/requests/{requestId}` (`ROLE_AGENT` if owner, `ROLE_ADMIN`, `ROLE_APPROVER`) -> `ControlledFileRequestResponse`.
- `AuditService`: supports `GET /api/audit` filtering/redaction for `entity_type = 'CONTROLLED_FILE'` with strictly allowlisted detail keys (`action`, `resourceId`, `fixtureId`, `sandboxInstanceId`, `executionId`, `expectedRevision`, `beforeRevision`, `afterRevision`, `receiptOutcome`, `reasonCode`, `decision`, `comment`, `retiredReason`) — never raw file contents.

### `ControlledFileRequestResponse` Schema
```json
{
  "id": "44444444-4444-4444-8444-444444444444",
  "agentId": "55555555-5555-4555-8555-555555555555",
  "agentCode": "AGT-002",
  "agentName": "Controlled File Agent",
  "sandboxInstanceId": "22222222-2222-4222-8222-222222222222",
  "action": "FILE_UPDATE",
  "resourceId": "synthetic-file:report",
  "fixtureId": "report",
  "expectedRevision": 0,
  "reason": "Apply synthetic reviewed report update",
  "decision": "HUMAN_APPROVAL",
  "status": "EXECUTED",
  "canonicalHash": "0123...",
  "approvedRequestHash": "0123...",
  "reviewComment": "Approved synthetic file update",
  "createdAt": "2026-12-12T00:14:00Z",
  "decidedAt": "2026-12-12T00:14:30Z",
  "expiresAt": "2026-12-12T00:24:00Z",
  "execution": {
    "executionId": "33333333-3333-4333-8333-333333333333",
    "status": "EXECUTED",
    "receiptOutcome": "APPLIED",
    "beforeRevision": 0,
    "afterRevision": 1,
    "reasonCode": "OPERATION_APPLIED",
    "claimExpiresAt": "2026-12-12T00:15:30Z",
    "claimedAt": "2026-12-12T00:15:00Z",
    "receiptCompletedAt": "2026-12-12T00:15:01Z",
    "reconciledAt": null
  }
}
```

---

## 6. Human Reviewer Presentation (Frontend Compatibility)

- Existing `GET /api/requests/pending` and `POST /api/approvals/{requestId}/decision` remain untouched so existing `isRequest` / `approvalResponse` validation in `frontend/src/api/validation.ts` never fails.
- Controlled-file pending approvals and unresolved `UNCERTAIN` / active-sandbox reconciliation controls render inside a dedicated **"Controlled File Approvals"** tab/section on `/app/approvals` (`ApprovalsPage.tsx`) backed by `frontend/src/api/controlledFiles.ts` and separate runtime type guards in `frontend/src/api/validation.ts`.
