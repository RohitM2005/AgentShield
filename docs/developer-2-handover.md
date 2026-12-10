# Developer 2 handover

**Contract approval: PENDING.** Review the proposed v0.2.1 contract with Developer 1. Record an explicit decision, date, reviewer and exact revision or file digest before branching. This handover grants no implementation approval on its own.

## System and ownership

AgentShield governs actions proposed by a deterministic Python agent. React provides the human dashboard, approvals, read-only Policies and a Playground. Interactive Playground submissions use the shared loopback mock only. In live mode the Playground is read-only and the terminal agent submits proposals. Spring Boot authenticates, checks permissions and policies, calculates risk, records human decisions and executes only stored actions through the trusted synthetic gateway. PostgreSQL is authoritative. The append-only audit trail records decisions and effects. Gemini, ESP32, ML, MCP and policy editing are deferred.

Developer 2 owns backend/ and its tests, restricted database schema, synthetic provisioning, auth, policy and risk evaluation, approval, execution, audit and reporting. Developer 1 owns frontend/, mock-server/, agent/, scripts/, demo-data/ and shared documentation. Shared changes need both developers’ agreement. Follow [AGENTS.md](../AGENTS.md), [SECURITY.md](../SECURITY.md) and the [backend phase instructions](../prompts/06-backend.md).

## Contract inventory

All paths have the /api prefix. The [Markdown contract](api-contract.md) and [OpenAPI specification](openapi.yaml) define wire shapes, resource IDs, error responses and roles.

| Method and path | Caller | Purpose |
|---|---|---|
| POST /auth/login | Public | Issue short-lived human JWT |
| POST /agents | ADMIN | Register and deliver key once |
| GET /agents | ADMIN | List agents without keys |
| PATCH /agents/{id}/status | ADMIN | Enable or disable |
| POST /requests | Agent key | Evaluate and record a proposal |
| GET /requests/{id}/status | Owner key | Poll or resume |
| GET /requests | ADMIN | List requests |
| GET /requests/pending | ADMIN or APPROVER | List pending requests |
| POST /approvals/{requestId}/decision | ADMIN or APPROVER | Approve or reject |
| POST /executions | Owner key | Execute by requestId only |
| GET /audit | ADMIN | Read redacted audit trail |
| GET /dashboard/stats | ADMIN | Read dashboard counts |
| GET /policies | ADMIN | Read seeded policies |

## Implementation requirements

- Use Java 21 LTS with a verified compatible Spring Boot version and pinned Maven wrapper. Use Spring Web, Security, JPA, Validation and PostgreSQL. Omit Lombok. Verify java, javac, JAVA_HOME, wrapper and PostgreSQL on Developer 2’s machine. Ask before any installation or configuration change.
- Use a restricted runtime DB role, agentshield_app. Separate schema ownership from the runtime role. Enforce append-only audit access, unique request-linked execution/effects, immutable proposal inputs, foreign keys and atomic state changes in PostgreSQL. Tables and integrity vectors are in [architecture](architecture.md). Use synthetic fixtures only.
- Hash passwords with BCrypt or Argon2. Validate JWT signature, expiry and role on every protected human route. The server derives agent identity from a cryptographically random key verified by a stored digest. ADMIN receives it once with Cache-Control: no-store. Follow [key handling](../SECURITY.md) for display, copy warning, cleanup and redaction. Keep secrets out of VITE variables, logs, browser storage and Git.
- Follow the [demo provisioning matrix](demo-provisioning.md). Attach six explicit grants to the chosen fixture agent UUID through trusted provisioning. Registration grants none. Use the same inputs and precedence as the mock.
- Follow ALLOWED or APPROVED → EXECUTING → EXECUTED/FAILED. Reject BLOCKED, PENDING, REJECTED and EXPIRED on execution. Recheck ownership, enabled status, current permission, mandatory policies, immutable request hash and bound approval before the atomic claim. Only one human decision or execution claim may win. Keep uncertain claims in EXECUTING and reconcile against durable effects. Never automatically rerun them.
- Return 201 BLOCK/BLOCKED for valid denied proposals. Check the [wire contract](api-contract.md) for 400/401/403/404/409/410. Return 200 for a recorded EXECUTED or FAILED response and 500 for an unexpected failure preventing a reliable response.

## Local setup and integration

After backend implementation approval, verify prerequisites in CMD with `java -version`, `javac -version`, `set JAVA_HOME`, `where psql` and, once supplied in backend/, `mvnw.cmd -v`. Provision a local agentshield database on port 5432 with the restricted role and approved schema. Use [the backend template](../backend/.env.example) for variable names. Set process variables privately or configure Spring to load an ignored local properties file. Spring does not automatically read .env. Supply unique private DB and JWT secrets. Permit only http://localhost:5173 for the local dashboard. From backend/, run `mvnw.cmd test` and `mvnw.cmd spring-boot:run` once the wrapper and application exist.

Use [the branch instructions](../CONTRIBUTING.md). Work on feature/backend from the approved main revision. Developer 1 can work against the shared mock on port 8081 without Java or PostgreSQL. Integrate reviewed feature branches on integration/mvp. Stop the mock, point both clients at http://localhost:8080/api, restart clients and run the [live integration checklist](integration-guide.md). Fail closed during an outage. Merge to main only after review.

## Approval checklist and deliverables

- [ ] Both developers agree on all 13 operations, strict schemas, roles, ownership disclosure, six mappings and decisions, key delivery, execution outcomes, polling, canonical hash and recovery. Record approval against the same revision in project-status.md.
- [ ] Deliver backend commit hash, version-pinned build/wrapper, non-destructive schema setup, synthetic provisioning instructions, configuration names and CMD startup steps.
- [ ] Run [the testing guide](testing-guide.md) against live PostgreSQL. Cover authentication, role/owner denials, spoofed fields, six demo flows, expiry, racing approvals, duplicate executions, hash mismatch, permission revocation, structured failures, service outage, crash recovery, audit permissions/redaction and sandbox boundaries. Show actual status codes, effect counts and database/audit evidence using synthetic data.
- [ ] Provide test commands, versions, expected/actual results, mode, remaining failures and integration steps. Obtain approval between backend subphases.

If Developer 2 cannot deliver, notify the user and preserve partial work. Only with explicit user approval may Developer 1 inspect and continue on feature/backend-fallback. Review any existing work before changes and label a mock-only demonstration as simulated.
