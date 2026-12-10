# AgentShield Python agent

Run the six synthetic governance scenarios through the mock or an explicitly selected compatible live API. This agent proposes actions, polls approval status and requests execution by ID. The gateway decides and owns all effects. Developer 2 approval of provisional OpenAPI v0.2.1 remains deferred.

## Windows CMD setup

Use Python 3.10 or newer. The agent and its unit tests use the standard library. From the workspace root:

```bat
cd agent
copy .env.example .env
python scenario_demo.py list
```

Fill the ignored `agent/.env` locally with the one-time key for the owning synthetic agent. Use simple `NAME=value` lines. Process environment settings override the private file. In mock mode the default API URL is `http://127.0.0.1:8081/api`. For live mode set `AGENTSHIELD_API_MODE=live` and either remove the base URL override or set `AGENTSHIELD_API_BASE_URL=http://127.0.0.1:8080/api`. Remote HTTP is rejected. HTTPS uses normal certificate validation. The transport uses direct connections, refuses redirects and keeps the selected endpoint for the entire run.

Outside a local mock, use only an authorized compatible live sandbox. Local live and developer browser acceptance were not tested in M5.

| Setting | Default |
|---|---|
| AGENTSHIELD_API_MODE | mock |
| AGENTSHIELD_API_BASE_URL | Selected mode's local URL |
| AGENTSHIELD_API_KEY | Required for network commands |
| AGENT_POLL_INTERVAL_SECONDS | 2 |
| AGENT_POLL_TIMEOUT_SECONDS | 120 |
| AGENT_HTTP_TIMEOUT_SECONDS | 10 |

## Terminal demonstration

```bat
python scenario_demo.py list
python scenario_demo.py run read-customers
python scenario_demo.py run send-bulk-email
python scenario_demo.py all
python scenario_demo.py status REQUEST_UUID
python scenario_demo.py resume REQUEST_UUID
```

Use a fresh synthetic run for `all`. It submits one request per scenario in canonical order. The terminal labels governance decisions and execution outcomes separately and shows null risk as **Not evaluated**. During a pending request, a human ADMIN or APPROVER uses the existing frontend Approval Center. In this demonstration approve SEND_BULK_EMAIL and reject DELETE_FILE. The client follows the actual gateway decision. Ctrl+C stops the command and exits with code 130.

The monotonic local wait is independent of the gateway deadline. A local timeout can leave the request pending. Use `resume` with the original UUID to continue waiting and execute an eligible result. `status` is read-only. An uncertain submission may have committed, so check Action Requests before submitting another proposal. For an uncertain execution, inspect the reported status and use the read-only command for follow-up. The client checks the original request once after an ambiguous execution response. It never sends an automatic replacement or retry. A gateway-confirmed FAILED outcome is terminal. An unresolved EXECUTING claim requires investigation.

The contract requires `reason` on a proposal along with `action`, `resource` and `params`. Reasons and parameters come from fixed synthetic fixtures. The poll path substitutes a UUID v4 for the OpenAPI `{id}` parameter. Execution sends only `requestId`. The terminal uses safe HTTP messages and never displays payload parameters or untrusted error bodies.

## Tests

From `agent/` in Windows CMD:

```bat
python -B -m unittest discover -s tests -v
python -B tests\integration_demo.py -v
```

The first command uses mocked transport for workflow cases, plus standard-library configuration and parsing tests. The second starts the real mock with its existing Node dependencies on an ephemeral loopback port and an in-memory SQLite store. It uses random temporary credentials and a separate test reviewer to drive the two decisions over HTTP. It checks six request states, four execution audit events and dashboard counts. The harness stops the process afterward. Both suites avoid the developer store.

## Later populated browser acceptance

Run this only with separate authorization to add synthetic records to the developer mock.

1. Confirm the existing mock on `127.0.0.1:8081` and the frontend on `localhost:5173` are at the intended revisions. Sign in as ADMIN and capture baseline dashboard counts.
2. Register a dedicated synthetic Operations Assistant through Agent Management. Copy the displayed key once into the ignored `agent/.env`. Keep it out of React, terminal commands, screenshots and shared logs. Retain the separate agent UUID for provisioning.
3. In Windows CMD from `mock-server/`, run `npm.cmd run provision-demo -- AGENT_UUID` using that UUID. Check that it has the six synthetic fixture grants. If the store already assigns those grants to a different UUID, stop and arrange a separately approved isolated demo store. Preserve the existing assignment and records.
4. In `agent/`, run `python scenario_demo.py all`. The reviewer approves SEND_BULK_EMAIL and rejects DELETE_FILE in Approval Center. If a local wait ends, resume the displayed UUID. Continue with the remaining individual scenarios so completed proposals are not submitted again.
5. Verify dashboard deltas of +6 total, +3 allowed, +1 blocked and +4 executed, with no new pending item from the run. Use the six request IDs to correlate the four execution audit events, the human approval and rejection, and the blocked security-setting request. Verify no execution effect for the rejected or blocked IDs.
6. If authorized, disable only the dedicated demonstration agent when finished. Preserve audit and request records.

## Troubleshooting and security

- A connection failure or invalid response stops the workflow. Check the selected mode, gateway address and current records before another attempt.
- HTTP 401 means the agent key was rejected. HTTP 403 can indicate a foreign request, disabled agent or changed permission. HTTP 409 indicates a conflict or existing execution claim. HTTP 410 means the gateway confirmed expiry.
- The mock retains original proposal text and reviewer comments in private SQLite records. The verification report classifies deliberately submitted secrets in free text as a medium-severity local data risk. Use synthetic data only. Never put real credentials or personal information in scenario text.
- The isolated HTTP test verifies the mock contract and synthetic workflow. It does not exercise the live backend, browser, or production effects.
