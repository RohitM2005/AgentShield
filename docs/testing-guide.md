# Test checklist
Record mode, date, test, expected, actual, evidence, pass/fail/not run. Test valid/invalid login, roles, agent key, disabled agent, missing permission, BLOCK precedence, fake risk/status, low risk allow, medium policy allow, high pending, approve/reject, expiry, execution before approval, cross-agent access, changed permissions, replay and concurrent execution/approval, tool failure, backend outage, audit redaction, sandbox path traversal, no real email, UI loading/error/empty states, responsive layout. Verify database state and audit entries, not only UI. Mock results are not security evidence. All runtime tests currently NOT RUN.

## Specification check

Run `npx --yes @redocly/cli@2.89.0 --version` and `npx --yes @redocly/cli@2.89.0 lint docs/openapi.yaml` against the final file. Record actual exit code, errors and warnings in project-status.md. Verify both canonical byte vectors in architecture.md. Use demo-provisioning.md as the shared expected behavior.

## Additional runtime acceptance cases

Check ADMIN one-time delivery, no-store, dialog dismissal/navigation cleanup, warning on copy, absence from logs and caches, and omission from agent listings. Verify that FAILED requires a nonretryable structured error and both clients display the correct outcome for HTTP 200. Simulate a transport disconnect or 500 and verify zero automatic retries. Verify 120-second polling timeout, resumption of the original ID and the independent 15-minute server deadline. In live PostgreSQL test simultaneous claims, permission changes, approval hash mismatch, crash before effect, crash after effect, retained unresolved claims, append-only reconciliation and unique request-linked effects. Record actual request status, effect count and audit events.
