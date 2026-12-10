# AgentShield mock server

M3 completes the 13 provisional v0.2.1 HTTP operations, including execution, audit and dashboard statistics. Developer 2 contract approval is **PENDING**. Use synthetic identities and data for the loopback-only mock.

## Windows CMD

From the project root after dependency installation is approved:

```bat
npm.cmd --prefix mock-server install --ignore-scripts
npm.cmd --prefix mock-server test
cd mock-server
copy .env.example .env
```

Set a randomly generated 32-byte hex `MOCK_JWT_SECRET` and two distinct mock passwords of 12–128 characters in the private `.env`. The seeded logins are `admin@agentshield.local` and `approver@agentshield.local`. Keep this configuration private and use it exclusively for this mock. Then run:

```bat
npm.cmd start
```

The service binds to `127.0.0.1:8081` and accepts browser requests from `http://localhost:5173`. Login is `POST http://127.0.0.1:8081/api/auth/login`. SQLite stores salted password hashes in the ignored `.local/mock.sqlite`. Restarting against the same database preserves the seeded identities. Changing password variables after initial provisioning leaves the saved password hashes in place. Node 24.12.0 reports built-in SQLite as experimental.

## Agent management and demo provisioning

Register through `POST /api/agents` using an ADMIN JWT. The registration response delivers the generated key once with `Cache-Control: no-store`. Transfer it privately to the owning Python agent's ignored local configuration. SQLite stores the key digest. Registration creates zero permissions.

Register the synthetic Operations Assistant, then use its UUID in a local CMD window in `mock-server/`:

```bat
npm.cmd run provision-demo -- AGENT_UUID
```

The command grants the designated ACTIVE agent exactly the six fixture action/resource pairs. Repeating it for the same UUID retains the grants and key. A different UUID cannot take over the assignment. Register the separate Observer normally and leave its permissions empty.

## Provisional assumptions

Agent search matches names and codes by case-insensitive substring. Setting the current status again succeeds without adding an audit event. Request search matches the request ID, agent code, action and resource by case-insensitive substring. SQLite keeps the original synthetic proposal and its canonical SHA-256 hash. Responses omit free-form parameters and redact the reason. The audit stores decision metadata. Pending requests expire on owner polling or ADMIN request listing at or after the original 15-minute deadline. The general malformed-input rule returns 400 for an invalid status-path UUID, although that operation omits 400 from its OpenAPI response list.

## Human approvals

ADMIN and APPROVER use Bearer JWTs for `GET /api/requests/pending` and `POST /api/approvals/{requestId}/decision`. The queue uses zero-based `page`, `size` from 1–100 (default 20), and optional `search` up to 100 characters. It returns `{items, total}` after expiry and filtering, ordered newest first and then by request ID.

Send `{"decision":"APPROVE","comment":"Reviewed synthetic request"}` or use `REJECT`. The comment is required and has 2–500 characters. A successful response is the updated redacted Request. The original deadline is retained. The state transition, reviewer record and audit event commit together. The audit contains the reviewer ID and outcome, and the reviewer comment stays in the private decision record. Existing non-pending states return 409. Expired requests return 410. Unexecuted approvals expire at the original deadline and retain their decision record.

## Synthetic execution

`POST /api/executions` accepts only `{"requestId":"<UUID v4>"}` and authenticates the owning agent with `X-API-Key`. The claim checks current enabled status, grants and policies, then checks the stored proposal hash and any approval hash and deadline. The synthetic archive handler updates a SQLite row. Drafts and outbox entries are SQLite effect records, and every handler operates on synthetic SQLite data. The mandatory security-setting block prevents execution of the synthetic configuration handler.

The claim, unique execution record and claim audit event commit before an effect begins. A second transaction commits the synthetic effect, final status and outcome audit together. A known missing sandbox fixture returns HTTP 200 with `status: "FAILED"` and a non-retryable error. An unexpected failure returns 500. A failure before the claim commits leaves the original state. Interruption after the claim preserves `EXECUTING`. SQLite rolls back a partially written effect. A committed effect stays paired with `EXECUTED`. Restart preserves both outcomes, and a later API attempt returns 409. Investigators can use the persisted claim and effect records. Reconciliation tooling is outside M3. These guarantees apply to this mock's SQLite transactions.

## Audit and dashboard

Both endpoints require an ADMIN Bearer JWT. `GET /api/audit` supports `page` (zero-based, default 0), `size` (1–100, default 20), `requestId` (UUID v4), `eventType` (exact match, 1–64 characters) and `search` (up to 100 characters). Search is a case-insensitive substring across event/request IDs, event type and actor. Newest events appear first, with reverse insertion order for equal timestamps. The response contains `{items, total}`. Each item contains `id`, nullable `requestId`, `eventType`, `actor`, redacted `details` and `createdAt`.

`GET /api/dashboard/stats` has no query parameters. It returns `totalRequests`, `allowed`, `blocked`, `pending`, `executed` and `riskDistribution: {low, medium, high}`. Counts use all proposals, original ALLOW and BLOCK decisions, current PENDING and EXECUTED states after expiry, and non-null scores in bands 0–29, 30–69 and 70–100. Agent status counts and a separate failure count are outside the response schema. These counting and search interpretations are provisional pending Developer 2 confirmation.

Python owns synthetic agent submissions. The server-side Playground runner is deferred.

See [M4 verification](M4-verification.md) for the operation audit, security limitations, isolated test command and populated browser acceptance procedure.
