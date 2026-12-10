# Antigravity prompt — 03-core-modules

Read AGENTS.md, CONTEXT.md, SECURITY.md, README.md, docs/api-contract.md and docs/project-status.md. Follow all approval rules. Inspect existing work first; propose plan before changes.

Build Agents registration/status and the authenticated ADMIN registration dialog specified in SECURITY.md, Requests filters/details, Approval Center with confirmation/comment/expiry, Audit Logs and read-only Policies. Implement contract-compatible mock endpoints and shared state. No fake success, no dead buttons. Gate: approve/reject/expiry flows, filtering, status changes, audit updates, responsive checks.

An authenticated ADMIN receives the new agent key once in the successful registration dialog. Generate it with a cryptographically secure random generator and keep only a secure verification digest in the backend. Send `Cache-Control: no-store`. Provide a Copy action in that dialog with a warning that the clipboard can be read or retained by other software. Clear the dialog and all in-memory copies on close, navigation or logout. Exclude the key from persistent frontend state, localStorage, sessionStorage, cookies, caches, React source, VITE variables, logs, analytics, audit events and errors. Listings and later responses omit it. There is no retrieval endpoint. Transfer it privately to the Python agent’s ignored `agent/.env`. The live Playground stays read-only.

For a completed execution, display success only for `status: EXECUTED`. Show the recorded error on `FAILED`.

Report changed files, commands, actual test results, blockers and simple explanation. Update status and changelog. Stop and ask permission before next phase.
