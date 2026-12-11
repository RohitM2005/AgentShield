# Local AgentShield MCP demonstration

One operator-launched stdio process represents one scoped synthetic agent. Its three tools reuse the reference client's proposal, status and execution operations against the provisional v0.2.1 loopback mock. The ordinary Python reference CLI keeps its standard-library dependency set.

## Install the reviewed SDK on Windows

Run these commands in CMD at the repository root on **64-bit CPython 3.14 for Windows**. This phase used Python 3.14.2. The lock contains the 29 reviewed wheel versions and SHA-256 hashes for this platform. For a fresh setup, first confirm that Git ignores the target and that it is absent. An existing Phase 48.2 environment can go directly to the verification commands.

```cmd
git check-ignore agent/.venv/pyvenv.cfg
if exist agent\.venv echo Existing environment: verify ownership before continuing.
py -3.14 -m venv agent\.venv
agent\.venv\Scripts\python.exe -m pip --isolated --disable-pip-version-check install --dry-run --index-url https://pypi.org/simple --only-binary=:all: --require-hashes -r agent\requirements-mcp.txt
agent\.venv\Scripts\python.exe -m pip --isolated --disable-pip-version-check install --index-url https://pypi.org/simple --only-binary=:all: --require-hashes -r agent\requirements-mcp.txt
agent\.venv\Scripts\python.exe -m pip check
agent\.venv\Scripts\python.exe -c "from importlib.metadata import version; from mcp.server import MCPServer; print(version('mcp'))"
```

## Run the isolated demonstration

With the existing mock Node dependencies available and Node 24.12.x, run from the root:

```cmd
cd agent
.venv\Scripts\python.exe -B -m unittest discover -s tests -p test_mcp_integration.py -v
.venv\Scripts\python.exe -B -m unittest discover -s tests -p test_mcp_workflow.py -v
py -3.14 -B -m unittest discover -s tests -p test_agent.py -v
py -3.14 -B tests\integration_demo.py -v
cd ..
npm.cmd --prefix mock-server test
```

The MCP integration suite starts the real gateway on an ephemeral loopback port, creates a new disposable SQLite directory and generates private per-run credentials. The fixture accepts no database path. The SDK client starts a separate adapter process, initializes MCP, lists tools and invokes them over its pipes. A separate synthetic reviewer authenticates over HTTP to approve the bulk email and reject the archive deletion. The test inspects persisted effect UUIDs and correlates audit events. Browser review is a separate acceptance step.

## Local stdio configuration

For an operator demonstration, first arrange an isolated mock and a registered ACTIVE agent with exactly the six trusted fixture grants. Use the agent's one-time key through private process configuration. Keep the developer database and its agents separate. A local MCP client should launch:

| Setting | Value |
|---|---|
| Executable | Absolute path to `agent\.venv\Scripts\python.exe` |
| Arguments | `-B` and the absolute path to `agent\mcp_server.py` |
| `AGENTSHIELD_API_MODE` | `mock` |
| `AGENTSHIELD_API_BASE_URL` | The isolated gateway's explicit `http://127.0.0.1:PORT/api` |
| `AGENTSHIELD_API_KEY` | The dedicated agent key, supplied privately by the launcher |

Pass these variables explicitly if the client filters inherited environment variables. The adapter skips the reference CLI's private environment file. Use the fixture test command above for an immediately runnable client and server pair. Starting the entry point by itself waits for a protocol client on stdin.

## Three tools

| Name | Input | Behavior |
|---|---|---|
| `run_synthetic_scenario` | `{"scenario":"SEND_BULK_EMAIL"}`, for example | One proposal. The original ALLOW may execute once. HUMAN_APPROVAL returns the original pending ID and UTC deadline immediately. BLOCK ends the operation. |
| `request_status` | `{"requestId":"<original UUID v4>"}` | Owning agent reads the authoritative lifecycle state. |
| `execute_authorized` | `{"requestId":"<original UUID v4>"}` | Reads status first; only ALLOWED or APPROVED can lead to one execution POST carrying that ID alone. |

Scenario identifiers are READ_CUSTOMERS, UPDATE_REPORT, DRAFT_EMAIL, SEND_BULK_EMAIL, DELETE_FILE and CHANGE_SECURITY_SETTING. All parameters and reasons come from the existing fixtures. Extra arguments are rejected. Tool output is limited to identifiers, enumerated action, decision, status, nullable score, expiry, confirmed synthetic effect metadata and fixed diagnostics. Approval remains in the independent human interface.

For a pending request, keep its ID, decide in the isolated Approval Center, call `request_status`, then invoke `execute_authorized` with the same ID if approved. The gateway enforces revocation, ownership, integrity, deadline and its transactional claim. Previously completed or denied requests produce no further effect. A fresh scenario invocation creates a fresh proposal; clients must disable mutation retries.

## Limits and failure handling

- **Per launch identity:** 16 KiB maximum UTF-8 input frame (including newline), two active calls, 30 accepted tool calls per rolling minute. An oversized frame ends the local input stream. Busy or rate-limited calls return immediately. Independent processes have independent budgets.
- **Deadlines:** each tool uses a monotonic 10-second gateway budget. Blocking HTTP runs in a disposable worker which is terminated and reaped on timeout or cancellation. Process startup, OS scheduling and cleanup can add elapsed time. The gateway can still commit a write after the local worker disconnects.
- **Unknown proposal:** stop and check Action Requests. A response without a verified UUID cannot safely be resumed. Do not submit a replacement automatically.
- **Unknown execution:** attempt one owner status read within the remaining budget. A confirmed terminal observation carries `reconciled: true`; the status endpoint cannot recover the original execution receipt. For unresolved claims, retain the request ID and seek operator review. A recorded FAILED outcome is terminal.
- **Credential boundary:** local OS account and private pipes are trusted. One workflow captures its process identity at startup. Keep separate registration keys and launch profiles for different operators/providers. The current trusted demo provisioner assigns the six grants to one UUID per store.
- **Deployment boundary:** stdio has no remote listener or OAuth layer. External connectivity requires a separately approved authenticated transport, validated connection-to-agent binding, service-wide limits and review of disclosure policy. Free text can persist at the gateway for other clients; this adapter accepts only fixed fixtures.
