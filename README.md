# AgentShield

## Unified v1.0 release

The release includes the React homepage and console, Java 21/Spring Boot backend, PostgreSQL migrations V1–V5, Python agent, OAuth MCP integration for ChatGPT and Claude, and controlled-file governance. Use the [loopback run scripts](scripts/README.md) for the Windows demo and the [remote MCP configuration guide](agent/REMOTE-MCP.md) for an explicitly configured HTTPS origin. See [release status](docs/project-status.md) for verification and deployment configuration.

AI agent governance gateway. The agent proposes; the backend decides; the trusted gateway executes. Review: 14 December 2026.

## Foundation setup history
1. Extract this kit into a new AgentShield folder. Open that folder in Antigravity. Attach the original implementation PDF and a screenshot of https://pin.it/6aSY3fJhC (reference not accessible during kit preparation).
2. Paste prompts/00-foundation.md. Review its plan and approve installations individually. Do not paste secrets into AI chat.
3. Review the final contract with Developer 2 using [the handover](docs/developer-2-handover.md). Record explicit approval before the foundation commit.
4. Git setup requires separate user approval. Follow the [Windows CMD procedure](CONTRIBUTING.md) for staged-file review, private origin and branches.
5. Paste prompts 01 through 05 individually; approve each phase only after its checks pass. Friend uses 06-backend.md independently. Use 07-integration.md and 08-review.md when both sides are ready. If friend cannot deliver, request explicit fallback authorization and inspect existing backend work first.

## Original foundation run plan
Frontend: `cd frontend`, `npm ci`, `npm run dev` (5173). Mock server: `cd mock-server`, `npm ci`, `npm start` (8081). Python: `cd agent`, `python -m venv .venv`, `.venv\Scripts\activate`, `python -m pip install -r requirements.txt`, `python scenario_demo.py`. Backend: `cd backend`, `mvnw.cmd spring-boot:run` (8080); configure PostgreSQL 5432 first. Use separate CMD windows. Copy each module's .env.example to its local ignored configuration; never use real credentials in examples. Spring reads environment variables, not .env automatically; document CMD set commands or an explicit loader.

## Foundation status at the time of planning
Phase 0.1 covers the foundation and specification only. See [validation evidence and pending approvals](docs/project-status.md). Mock mode is a simulation, not a security guarantee. Advanced Gemini, ESP32, ML, MCP and policy editing are deferred.
