# Antigravity prompt — 05-python-agent

Read AGENTS.md, CONTEXT.md, SECURITY.md, README.md, docs/api-contract.md and docs/project-status.md. Follow all approval rules. Inspect existing work first; propose plan before changes.

Create agent/ with httpx client, tools.py proposal builders, agent.py, scenario_demo.py, requirements and env example. Use bounded polling, timeout, owner API key from environment, fail closed, execute only allowed/approved requestId, no automatic execution retries. No direct protected tools or Gemini yet. Test against shared mock server and verify dashboard sees same requests. Gate: all three decisions, rejection, expiry, outage and replay handling; actual test output.

Poll the owning agent’s original request with GET /api/requests/{id}/status. Poll every 2 seconds for at most 120 seconds. On timeout stop, show the original request ID and explain that approval may still be pending. Never mark it EXPIRED or submit a replacement. Proposed terminal resume flow: accept an existing request ID, authenticate from the same private agent/.env and poll that ID for another bounded interval. Use only the backend’s current state and 15-minute deadline. Execute using the original requestId only when eligible. Inspect the HTTP 200 body: EXECUTED means success, FAILED displays its sanitized error. A 500 or transport failure requires checking status; never retry execution automatically.

Report changed files, commands, actual test results, blockers and simple explanation. Update status and changelog. Stop and ask permission before next phase.
