# Changelog

## Phase 51 — 2026-12-13

- Retargeted the Linux CI database to PostgreSQL 16.16 and updated Render configuration instructions for the provisioned Neon project.
- Matched the deployment CI database to Neon PostgreSQL 18.7 and verified the intended JDBC TLS configuration reaches authentication.
- Added an isolated GitHub Actions gate for Linux container memory, CPU, TLS, migrations, and authenticated read-only MCP checks. The workflow is scoped to deployment-branch pushes.


- Prepared an isolated Render and Neon deployment branch with a Free Docker service and React Static Site.
- Added a hash-locked Linux MCP environment, two-phase cloud bootstrap, loopback routing and readiness checks. The local worker and application behavior retain their release configuration.
- Public approval remains gated on a Linux container build and memory/CPU smoke test plus verified Neon TLS connectivity.

## Phase 50 — 2026-12-12

- Integrated the frontend and Python agent, both backend branches, and the reviewed public homepage on `release/agentshield-v1.0`.
- Included PostgreSQL migrations V1–V5, OAuth MCP integration, the controlled-file worker, and the existing governance, approval, execution, and audit flows.
- The Windows launcher can use the in-repository backend. The Maven wrapper is executable in Unix checkouts.

## Planning kit — 2026-12-10
Initial proposed contract, rules and phase prompts. No implementation yet.

## Phase 0.1 foundation corrections — 2026-12-10

Restored the reviewed operation and schema baseline into the empty OpenAPI file. Proposed v0.2.1 specifies one-time ADMIN key delivery, strict wire formats, status-dependent execution responses, approval/hash binding, atomic claims and recovery. Documented shared fixture provisioning, Python polling/resume, protected Git setup and Developer 2 handover.

- Contract and security: `docs/api-contract.md`, `docs/openapi.yaml`, `docs/architecture.md`, `SECURITY.md`.
- Team and phase instructions: `README.md`, `AGENTS.md`, `CONTEXT.md`, `CONTRIBUTING.md`, `prompts/03-core-modules.md`, `prompts/04-playground-testing.md`, `prompts/05-python-agent.md`, `prompts/06-backend.md`.
- Integration, testing and handover: `docs/demo-provisioning.md` (new), `docs/developer-2-handover.md` (new), `docs/testing-guide.md`, `docs/integration-guide.md`, `docs/design-system.md`.
- Configuration and progress: `.gitignore`, `frontend/.env.example`, `mock-server/.env.example`, `agent/.env.example`, `backend/.env.example`, `docs/project-status.md`, `CHANGELOG.md`. The existing root template was inspected.

Executed `npx --yes @redocly/cli@2.89.0 --version` (2.89.0) and `npx --yes @redocly/cli@2.89.0 lint docs/openapi.yaml` (exit 0, zero errors, three reviewed warnings). Bundle inspection and SHA-256 checks agreed on 13 operations, six mappings and both test vectors. Environment probes located bundled Maven 3.9.9 outside PATH. See the [status record](docs/project-status.md) for commands, tool versions, warning reasons and scope. Developer 2 approval, Git setup approval, design reference and Phase 01 approval remain pending. All runtime tests are NOT RUN.

## GitHub foundation published — 2026-12-10

Published provisional contract v0.2.1 at `99fd2f4b16bf7a973e210a5ed4925fd8db3bac61` in the private AgentShield repository. Pushed main with `git push -u origin main` and both development branches with `git push --atomic -u origin feature/frontend-agent feature/backend`. Verified all three hashes with `git ls-remote --heads origin`. Each local branch tracks its matching origin branch. Developer 1 switched to feature/frontend-agent.

This follow-up updates only CHANGELOG.md and [project-status.md](docs/project-status.md). Developer 2 contract approval and permission to push the documentation commit remain **PENDING**. Phase 01 has not started.
