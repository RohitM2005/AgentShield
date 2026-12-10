# Antigravity prompt — 06-backend

Read AGENTS.md, CONTEXT.md, SECURITY.md, README.md, docs/api-contract.md and docs/project-status.md. Follow all approval rules. Inspect existing work first; propose plan before changes.

Read docs/developer-2-handover.md, docs/openapi.yaml and docs/demo-provisioning.md. Obtain both developers’ explicit contract agreement before coding.

FRIEND ONLY (or explicitly authorized fallback). Clone approved main, branch feature/backend. Work only backend/ and agreed docs. Check Java 21, Maven wrapper, PostgreSQL; ask before installs. Spring Boot Web, Security, JPA, Validation, PostgreSQL; no Lombok. Implement schema, seed synthetic data, restricted DB role, JWT and hashed keys, permission/policy/risk engine, approvals, immutable requests, atomic execution, sandbox tools, audit and stats exactly per contract and SECURITY.md. Use migrations if feasible; never destructive schema reset without approval. Split into skeleton/auth, decision/approval, execution/audit; stop after each subphase for approval. Test JUnit/integration with PostgreSQL and API examples. Gate: contract tests and security checklist pass; provide commit hash, startup steps, env names and actual test results. Do not touch frontend or agent.

Report changed files, commands, actual test results, blockers and simple explanation. Update status and changelog. Stop and ask permission before next phase.
