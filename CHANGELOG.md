# Changelog
## Planning kit — 2026-12-10
Initial proposed contract, rules and phase prompts. No implementation yet.

## Phase 0.1 foundation corrections — 2026-12-10

Restored the reviewed operation and schema baseline into the empty OpenAPI file. Proposed v0.2.1 specifies one-time ADMIN key delivery, strict wire formats, status-dependent execution responses, approval/hash binding, atomic claims and recovery. Documented shared fixture provisioning, Python polling/resume, protected Git setup and Developer 2 handover.

- Contract and security: `docs/api-contract.md`, `docs/openapi.yaml`, `docs/architecture.md`, `SECURITY.md`.
- Team and phase instructions: `README.md`, `AGENTS.md`, `CONTEXT.md`, `CONTRIBUTING.md`, `prompts/03-core-modules.md`, `prompts/04-playground-testing.md`, `prompts/05-python-agent.md`, `prompts/06-backend.md`.
- Integration, testing and handover: `docs/demo-provisioning.md` (new), `docs/developer-2-handover.md` (new), `docs/testing-guide.md`, `docs/integration-guide.md`, `docs/design-system.md`.
- Configuration and progress: `.gitignore`, `frontend/.env.example`, `mock-server/.env.example`, `agent/.env.example`, `backend/.env.example`, `docs/project-status.md`, `CHANGELOG.md`. The existing root template was inspected.

Executed `npx --yes @redocly/cli@2.89.0 --version` (2.89.0) and `npx --yes @redocly/cli@2.89.0 lint docs/openapi.yaml` (exit 0, zero errors, three reviewed warnings). Bundle inspection and SHA-256 checks agreed on 13 operations, six mappings and both test vectors. Environment probes located bundled Maven 3.9.9 outside PATH. See the [status record](docs/project-status.md) for commands, tool versions, warning reasons and scope. Developer 2 approval, Git setup approval, design reference and Phase 01 approval remain pending. All runtime tests are NOT RUN.
