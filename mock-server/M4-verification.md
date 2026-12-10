# M4 security and integration verification

This report covers the loopback mock and provisional OpenAPI v0.2.1. Developer 2 contract approval is **PENDING**. The final suite passed 33 tests, including all 29 earlier tests and four new M4 tests. Failures and skips were zero. The tests used temporary synthetic databases and ephemeral loopback ports.

## Contract audit

The M4 loopback scenario and isolated HTTP tests exercised successful responses for all 13 operations and validated them against the OpenAPI response schemas, including required fields and nullability. The shared router validates documented request bodies, path and query parameters, and normalizes validation errors. The authorization matrix exercised missing, invalid, tampered and expired bearer tokens, role separation, and credential-type substitution. Error assertions used the documented schema wherever the operation defines that status.

| Method and path | Caller | Verified behavior |
|---|---|---|
| POST /api/auth/login | Public | 200 for valid credentials, 401 for invalid credentials and 400 for invalid input. JWT response uses no-store. M4 rejects undeclared query fields through the same validator as the other routes. |
| POST /api/agents | ADMIN | 201 with one-time key and no-store. Strict name body and zero default grants. |
| GET /api/agents | ADMIN | 200 with items and filtered total. page, size, status and search work. Keys and digests are omitted. |
| PATCH /api/agents/{id}/status | ADMIN | 200 with the updated state. Malformed IDs return 400 and unknown IDs return 404. Reapplying the same state returns 200. |
| POST /api/requests | Agent key | 201 for each valid decision including BLOCK. 400 for invalid action/resource combinations, malformed params or spoofed fields. Unknown keys return 401. |
| GET /api/requests/{id}/status | Owning agent key | 200 with redacted Request, 403 for a foreign request, 404 for a missing request. Expiration is reflected on owner polling. |
| GET /api/requests | ADMIN | 200 with items and filtered total. page, size, status, decision and search work. |
| GET /api/requests/pending | ADMIN or APPROVER | 200 with actionable requests, using page, size and search. Expired requests are excluded before totals and pagination. |
| POST /api/approvals/{requestId}/decision | ADMIN or APPROVER | 200 for valid decisions, 400 for malformed body or ID, 404 for missing request, 409 for conflicts, 410 at expiry and 500 on unexpected audit write failure. |
| POST /api/executions | Owning agent key | 200 with EXECUTED or known FAILED outcome. 400 for invalid or extra fields, 401 for missing/invalid key, 403 for ownership or current authorization denial, 404 for missing request, 409 for conflicting state/replay, 410 for expired approval and 500 on unexpected integrity/storage failure. |
| GET /api/audit | ADMIN | 200 with items and filtered total. page, size, requestId, eventType and search work. Invalid parameters return 400. |
| GET /api/dashboard/stats | ADMIN | 200 with exact persisted schema fields for empty and populated stores. Expiry is applied before counting. |
| GET /api/policies | ADMIN | 200 with five enabled fixture policies. DRAFT_EMAIL uses the default low-risk path. |

Protected operations return 401 for unusable credentials and 403 for an authenticated caller with the wrong documented role or ownership, as applicable. The tests cover representative validation and failure branches. They do not force every possible 500 or manufacture a generated agent-identity collision to exercise the reserved 409 registration response.

### Discrepancies and choices for Developer 2

- The general malformed-input rule returns 400 for a bad request-status UUID. That operation's OpenAPI responses omit 400. The shared validator also returns 400 for undeclared query input on policies, dashboard and owner status, whose operation response lists omit it.
- The local CORS guard rejects a disallowed Origin with 403 before dispatch. The login and some agent-only operations do not list this transport-level denial. The mock maps its 16 KiB body-limit rejection to the generic 400 envelope. The contract gives no byte limit, and very large JSON encodings can hit it.
- Agent status updates use an idempotent 200 for the same requested state. OpenAPI advertises 409 but does not identify a state-toggle conflict. Audit search fields and stable ordering follow the mock README. Pagination limits and fields come from OpenAPI.
- Dashboard counts are provisional. All requests contribute to totalRequests, original ALLOW and BLOCK decisions to allowed and blocked, current states to pending and executed, and only non-null scores to riskDistribution. The schema has no agent or separate failure counters.

## Isolated result

The canonical run produced four effects. READ_CUSTOMERS, UPDATE_REPORT and DRAFT_EMAIL moved from ALLOWED to EXECUTED. SEND_BULK_EMAIL moved from PENDING through APPROVED to EXECUTED. DELETE_FILE moved from PENDING to REJECTED with its archive entry intact. CHANGE_SECURITY_SETTING stayed BLOCKED with its setting intact. Approval alone left the effect count at zero. The observer check ran after the six-request totals were captured and produced no effect.

The dashboard returned totalRequests 6, allowed 3, blocked 1, pending 0, executed 4, and risk distribution low 1, medium 2, high 2. The configured score of 95 for the blocked security-setting fixture is not evaluated after the mandatory block. Its returned score is null and contributes to no risk bucket. The regression suite also checked the dashboard before and after expiry.

Concurrent reviewers and execution callers each produced one winner. Persisted effect counts confirmed replay prevention. An audit failure rolls back the associated decision or write transaction. When an execution claim has already committed, a later failure preserves EXECUTING and prevents replay. A restart keeps that claim available for authorized inspection of the request ID, execution record, effect receipt and audit history. The mock has no recovery HTTP endpoint. These checks demonstrate local SQLite behavior.

### Security findings and limitations

| Severity | Finding |
|---|---|
| Medium, local data handling | Original proposal fields and approval comments are retained privately for integrity and review. A user who deliberately places a secret in free text can persist it in those local records. Response and audit views redact this text. This mock is intended for synthetic inputs. |
| Low in the loopback deployment | Authentication has no application-level rate limiter. Password verification is synchronous. A local process can consume service capacity. |
| Low in the loopback deployment | HTTP is cleartext over loopback. CORS limits the browser origin and does not authenticate clients. SQLite audit triggers protect normal application operations. An administrator controlling the database file can bypass them. |
| Operational | Unresolved EXECUTING claims remain for investigation, with no automatic replay or administrative reconciliation endpoint. An interruption after claim may require inspecting local evidence. |

The final npm audit reported zero known vulnerabilities. No package changes were applied. The credential tests verified salted Argon2id password hashes, generated agent keys with stored SHA-256 digests, one-time key response with no-store, and absence of generated raw credentials in the test SQLite file under normal credential handling. Safe error envelopes and audit views excluded test secrets. Request logging is disabled.

## Repeat the isolated run

With the existing mock dependencies present, run from the workspace root in Windows CMD:

```bat
npm.cmd --prefix mock-server test
```

For only the M4 cases, run `node --test mock-server/test/m4.test.js`. The harness creates random temporary credentials in memory, seeds synthetic fixtures, opens an ephemeral loopback listener, and cleans up its SQLite file. No values are printed. The developer database is outside the test procedure.

## Later populated browser acceptance

This procedure awaits authorization to use the developer mock and was not run in M4.

1. Confirm the mock on 127.0.0.1:8081 is running the intended revision and the frontend on localhost:5173 points to it. Use the existing local synthetic operator and APPROVER/ADMIN accounts. Keep its API key in the authorized agent client configuration.
2. Snapshot the dashboard counts. Submit the six canonical proposals once with the authorized agent client. Execute the three ALLOW requests, approve bulk email as a human, then execute it from the agent client. Reject archive deletion and verify the security-setting request stays blocked.
3. As ADMIN, check the request list, distinct states, Details, search and pagination. As APPROVER, check the pending queue and decision confirmations. Confirm Dashboard and Audit are unavailable to APPROVER.
4. As ADMIN, verify the dashboard deltas are +6 total, +3 allowed, +1 blocked and +4 executed, with no new pending item from the run. Check request-correlated audit events and ensure payloads, comments and credentials stay redacted. If using an empty isolated fixture store instead, use the absolute counts above.
5. Confirm loading, empty, denied and disconnected states through browser controls and confirm stale pending entries stop being actionable. Record results with synthetic IDs and redact screenshots. Avoid resetting the developer store or probing existing demonstration agents during the test.

The mock contract is ready for M5 Python client integration testing. Use agent-only authentication, keep credentials local, poll within the prior 120-second bound, and check recorded status after transport errors without automatically retrying execution. M5 and live-backend verification are separate approvals.
