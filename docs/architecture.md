# Architecture
React dashboard -> REST API <- Python agent. Spring Boot -> PostgreSQL and allowlisted sandbox execution. Mock HTTP server replaces Spring only in development; browser and Python share mock state. Live mode never falls back to mock. Backend modules: auth, agents, requests, policy, risk, decision, approvals, execution, audit, dashboard, config. Tables: users, agents, resources, permissions, policies, agent_requests, risk_assessments, approvals, execution_records, audit_logs. See original PDF pages 5–9 for columns and decision flow.

## Identity and request integrity

The browser uses a short-lived human JWT. Only the authenticated ADMIN registration dialog receives a full agent key once, under the handling rules in [SECURITY.md](../SECURITY.md). The Python client authenticates from its private environment. The live Playground is read-only.

1. Authenticate the agent, strictly validate the proposal and reject unknown fields, duplicate JSON member names and invalid Unicode. Allocate an immutable server UUID v4. Keep the entire original request, including its reason, in trusted storage. Keep redacted response views separate.
2. Build an object with exactly `requestId`, `agentId`, `action`, `resource`, and `params`. Use lowercase canonical UUID strings from server records and the exact validated action, resource and parameter values. Preserve arrays, string contents and absent optional fields. The immutable reason is explanatory and outside the execution digest.
3. Serialize with the JSON Canonicalization Scheme (RFC 8785). Sort object keys recursively by UTF-16 code units, preserve array order, use canonical JSON escaping and number rendering, and perform no Unicode normalization. Current numeric parameters are bounded integers. Hash the UTF-8 bytes without BOM, spaces or trailing newline with SHA-256. Store the 64 lowercase hexadecimal characters alongside the request.
4. For a human decision, atomically check the pending state and the server deadline. Store the request ID, exact hash, reviewer, decision, comment, expiry and decision time. A competing decision receives 409. Use one server deadline, 15 minutes from proposal creation. Approval does not restart the clock. At or after the deadline, an unexecuted pending or approved request expires. A previously claimed execution is never reopened by expiry.
5. At execution, authenticate the owner and recheck enabled status, current permission, mandatory policies, stored action/resource/params, recomputed digest and lifecycle. Only ALLOWED or APPROVED may be claimed. If approval is now required, demand a valid unexpired approval for the same ID and digest. Refuse if the stored request or approval fails integrity validation. Never accept replacement parameters. A hash detects differences against a trusted reference. Trusted records, access controls and server authorization remain necessary.

### Synthetic SHA-256 vectors

Each line in a code block below is the complete canonical JSON byte input without its terminating newline. Treat each as an independent fixture. Reordering input object properties must give the same digest. Changing the request ID or array order must change it.

```json
{"action":"READ_CUSTOMERS","agentId":"22222222-2222-4222-8222-222222222222","params":{"fields":["segment","name"],"filter":"ACTIVE","limit":2},"requestId":"33333333-3333-4333-8333-333333333333","resource":"customers-db"}
```

SHA-256 `9b1ae831e668e6ccea3f310ce8fbf418fcc9395da86dbac4aa8345f734cb0cd2`

```json
{"action":"UPDATE_REPORT","agentId":"22222222-2222-4222-8222-222222222222","params":{"reportId":"Q4-2026","section":"totals","summary":"Café \"A\""},"requestId":"33333333-3333-4333-8333-333333333333","resource":"quarterly-report"}
```

SHA-256 `13b7b25294d09726c56805307f32eb93c8f6592c4920daa5fa04296cba010b30`

## Claim, effect and recovery

In one database transaction, recheck the conditions above against current records, conditionally claim EXECUTING and insert a durable execution record unique on request ID. Commit the claim before invoking a tool. A losing or repeated claim returns 409. Serialize authorization changes and claim checks so that a stale check cannot win. Tie synthetic effects to the same request ID, using a unique effect record and a common transaction with the outcome and audit entry when possible.

On a known outcome, record EXECUTED or FAILED and its audit event. A tool error with an established failure returns HTTP 200 and the structured FAILED response. An unexpected server failure preventing a reliable outcome returns 500 if a response can be sent. Clients never automatically retry on transport failure or 500.

After a crash, retain the request ID, execution record and EXECUTING claim. Never rerun the action or reset it to APPROVED or ALLOWED. Authorized investigators compare the original hash, durable execution and synthetic effect records. Record findings, evidence and investigator identity in the append-only audit trail. Finalize EXECUTED only on affirmative evidence of completion, or FAILED on evidence of definitive failure. An absent file or a missing outbox row alone may be inconclusive. Keep unresolved cases in EXECUTING, unavailable for another claim. Administrative reconciliation tooling is deferred. This procedure adds no endpoint or lifecycle status.
