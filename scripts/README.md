# AgentShield Local Scripts (Loopback Only)

Repeatable Windows CMD scripts for the persistent Phase 48.7B live integration environment without modifying `.env.example`, mock-mode defaults, or the PostgreSQL system service on port `5432`.

## Scripts

- `live-pg5433-start.cmd` — Initializes (on first run) and starts a user-owned PostgreSQL 16 demo cluster at `%LOCALAPPDATA%\AgentShield\pg16-demo\data` bound strictly to `127.0.0.1:5433`, with non-superuser role `agentshield_app` owning database `agentshield`. Prompts securely (`AsSecureString`) for initial passwords when `DB_PASSWORD` is unset.
- `live-backend-start.cmd` — Ensures PostgreSQL on `127.0.0.1:5433` is running, selects Eclipse Temurin JDK 21, binds Spring Boot strictly to `127.0.0.1:8080`, applies Flyway `V1`–`V5` migrations automatically, and loads private values either from an ACL-restricted `%LOCALAPPDATA%\AgentShield\pg16-demo\live-credentials.env` file or interactive masked prompts.
- `live-frontend-start.cmd` — Launches Vite strictly on loopback (`127.0.0.1:5173` / `http://localhost:5173`) with `VITE_API_MODE=live` and `VITE_API_BASE_URL=http://localhost:8080/api` in process environment only, preserving mock mode (`npm run dev` on port `8081`).
- `live-env-stop.cmd` — Cleanly stops ports `5173`, `8080`, and the isolated PostgreSQL cluster on `5433` while leaving system service `postgresql-x64-16` on `5432` untouched.

The backend launcher uses the integrated `backend\` directory when available. An explicit `AGENTSHIELD_BACKEND_DIR` still takes precedence, and split checkouts can use the previous sibling-worktree default.
