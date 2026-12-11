# Phase 48.8B proposed Windows executor interface

**Final approval pending.** This shared handoff aligns the private-pipe executor with Gemini's proposed additive V5 migration and dedicated controlled-files API namespace. The current live MCP tools, backend API, and standalone file module remain in use as previously approved.

## Backend authority and transport

Spring Boot remains the sole approval authority. The proposed `/api/controlled-files` namespace uses existing agent authentication, role-checked human approval, proposal hashing and execution claims. The namespace may report normal request status. It has no agent-accessible executor or receipt lookup routes. Internal claim dispatch, receipt lookup and reconciliation stay behind the backend boundary.

The three permissions are `FILE_READ`, `FILE_UPDATE`, and `FILE_DELETE`, each scoped to the exact resource `synthetic-file:report` or `synthetic-file:archive`. Keep them distinct from the existing synthetic database actions. Require an approved, unexpired request for all three permissions, including a read.

Run one fixed Windows executor as a child of the Spring Boot service under its dedicated, restricted Windows account. Send bounded, strict UTF-8 JSON frames over the child's private inherited stdin and stdout. Use a fixed executable and script path with no shell. The service and worker trust the private pipes as the local authentication boundary. Other Windows accounts must have no access to the worker's sandbox or pipes. The worker receives no agent API key, reviewer JWT, or database credentials. This proposal adds no network listener.

The standalone module currently combines private file storage with a local proposal-and-approval demonstration. Keep that demonstration separate. The integration would reuse its allowlisted fixture store, Windows handle protections, revision checks and serialized effects through a private entry point that accepts only backend claims. The worker receives no capability to approve requests or issue standalone approval tickets.

## Version 1 frames

| Frame | Required fields |
|---|---|
| Worker ready | Protocol version, fresh sandbox instance ID, supported resource IDs, current revision and presence for each resource |
| Execute | Protocol version, execution ID, request ID, agent ID, approved proposal hash, sandbox instance ID, permission, resource ID, expected revision, and absolute UTC expiry |
| Receipt | Protocol version, execution ID, request ID, approved proposal hash, sandbox instance ID, permission, resource ID, expected revision, before and after revisions and presence when known, outcome, start and finish timestamps when known, and a bounded reason code |
| Receipt lookup | Protocol version, sandbox instance ID, and execution ID. Only Spring Boot may send this frame over the private pipe. The reply is the stored receipt, `IN_PROGRESS`, or `UNKNOWN`. Lookup performs no effect. |

Use UUIDs for claim and sandbox IDs, SHA-256 for the existing proposal hash, and nonnegative integer revisions. Spring Boot and the worker use the same permission and resource IDs on the wire. A fixed worker map translates these to the standalone module's `READ`, `UPDATE`, or `DELETE` and the fixtures `report` or `archive`. The backend binds the sandbox instance, resource ID, permission, and expected revision to the immutable proposal covered by approval. The worker owns the fixed update bytes. A changed fixture catalog requires a new sandbox instance and approval. Reject unknown fields, unknown versions, mismatches, and expired claims. Paths, source or destination names, caller-supplied bytes, and command strings are outside the schema. Receipts and audit rows carry no file contents or credentials.

## V5 persistence and serialization

Use an additive Flyway V5 migration. Preserve the v0.2.1 routes and existing execution and audit tables. The required new durable state is a fixture row keyed by resource ID and a controlled-file extension keyed by the existing execution ID. The fixture row holds its current sandbox instance, revision, presence, and active execution ID if reserved. The execution extension binds the exact sandbox, permission, resource, expected revision, proposal hash and expiry to the existing execution record and records its receipt or reconciliation state. Gemini should confirm table and column names in the migration review.

Reserve the fixture row for **every** operation, including reads. Requests may wait for approval concurrently, but only one committed execution claim may hold a resource's reservation. A reservation is released only by finalizing the matching claim or by an auditable operator reconciliation or retirement. A replacement sandbox does not release an unresolved reservation automatically.

## Claim, receipt, and recovery

1. Under the existing database transaction, lock the request and reserve the fixture revision for the operation. Validate ownership, agent status, permission, current policy, the human decision and approval hash, expiry, and the expected sandbox instance and revision. Atomically commit `EXECUTING`, one unique execution row per request, the controlled-file claim binding, the fixture reservation, and the claim audit event. Dispatch only after commit. Include an expiry no later than the approval deadline.
2. The worker validates the frame and consumes the execution ID under its lock before doing I/O on that fixture. It rechecks the sandbox instance, revision and expiry immediately before the operation. An exact duplicate may return an existing receipt or `IN_PROGRESS`, with no second effect. Reject an execution ID reused with different claim fields. Keep the existing handles and approved synthetic fixtures for the life of that sandbox instance. A new worker instance refuses old claims.
3. Use `APPLIED` when the operation completed and its effect was verified, `NOT_APPLIED` only when the worker can establish that it made no effect, and `UNCERTAIN` when an effect may have happened. The backend matches the receipt's identifiers, proposal hash, instance, permission, resource, and expected revision against the committed claim. For `APPLIED`, require a recorded start before expiry and a finish at or after the start. Require an unchanged revision and presence for a read, an increment of one with the fixture still present for an update, and an increment of one with a tombstone for a delete. Validate receipt shape and permitted outcome combinations before updating any state. Store the terminal receipt, fixture state and correlated audit event in one conditional transaction that checks the reservation's execution ID. Exact repeated receipts are idempotent. Invalid, conflicting or uncertain evidence never releases the reservation.
4. If the receipt is lost while the original worker is alive, query that worker's receipt cache without invoking execution again. If the worker exited, its receipt is unavailable, or a partial effect cannot be ruled out, retain the committed claim for reconciliation and keep that fixture reserved. Use `EXECUTING` with internal reconciliation metadata until the effect is established. A new sandbox's fixture contents cannot prove an earlier effect. An authorized operator may retire the old sandbox and approve a fresh request after documenting the unresolved outcome. This version does not attempt automatic recovery across a worker crash. PostgreSQL and the Windows filesystem cannot share a transaction.

## Review gates

Gemini and the backend owner should confirm the post-commit dispatch point, the V5 table and constraint names, the exact public route suffixes, and the restricted Windows service identity before implementation. Acceptance must cover competing reads and mutations, stale revisions, expired claims, malformed and conflicting receipts, lost receipts, worker restarts, and junction or symbolic-link rejection under that service identity.
