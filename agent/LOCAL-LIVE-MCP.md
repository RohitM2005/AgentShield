# Phase 48.7C local live MCP

Set `AGENTSHIELD_API_MODE=live` and `AGENTSHIELD_API_BASE_URL=http://127.0.0.1:8080/api` exactly. Inject the dedicated synthetic agent's key as `AGENTSHIELD_API_KEY` in the launcher's private process environment. Use the provisioned agent key for the selected Spring Boot gateway. The adapter uses the existing proposal, status and execution API and retains the fixed synthetic tool catalog.

- **Stdio:** Launch `agent\.venv\Scripts\python.exe -B agent\mcp_server.py` from the repository root through a trusted local MCP client.
- **Streamable HTTP:** Launch `agent\.venv\Scripts\python.exe -B agent\mcp_remote.py` with `AGENTSHIELD_MCP_REMOTE_HOST=127.0.0.1` and an unused port. Leave `AGENTSHIELD_MCP_PUBLIC_ORIGIN` unset. Configure the operator's existing OAuth passphrase privately, use a loopback client and register a loopback callback. Enabled OAuth principals need separate scoped agent credentials. The live server rejects hosted callback registration, non-local origins, non-loopback peers and forwarded or Cloudflare headers.
- **Mock:** Set `AGENTSHIELD_API_MODE=mock` and an explicit numeric loopback mock destination. The disposable identity proof still applies to all public MCP launches. Keep both live ports out of tunnel and reverse proxy configurations. An intermediary controlled by the same host can present itself as a local client, so loopback validation alone cannot enforce tunnel topology.

Shared runtime testing requires explicit authorization and coordination with the owners of the frontend and live database. Use a dedicated synthetic agent and confirm its permissions and audit attribution before submitting a live proposal.

## Controlled file integration design

The Phase 48.6A Windows module remains standalone. Before exposing any additional action, update the backend contract, permissions and action catalog explicitly. Restrict it to named synthetic fixtures and fixed update content. Preserve read, update and delete as distinct permissions.

1. The backend authenticates the agent, derives its identity from its scoped key, and persists an immutable proposal containing the agent ID, action, fixture ID, expected revision and expiry. Apply the backend's policy and approval rules. Require independent, role-checked human approval for the controlled-file operations. Bind the reviewer decision to the exact proposal hash and deadline.
2. On execution, authenticate ownership again and recheck the permission, policy, approval, expiry, proposal hash and fixture revision. In a database transaction, conditionally transition the request to `EXECUTING`, create a unique execution claim, and persist an audit event. Reject replay and concurrent claims before dispatch.
3. Let only a trusted local executor accept a claimed operation from the backend. Verify the claim and carry its identifier through the effect and result. Use the sandbox's fixed fixture selection and handle protections. The MCP process receives neither the standalone module's reviewer callable nor an API that can mint approvals.
4. Persist the terminal result and its correlated audit event. The database transaction and a Windows filesystem effect cannot be committed together. Use durable execution evidence and reconcile interrupted claims against the fixture revision and receipt before advancing state. Leave uncertain effects unresolved for investigation. Keep UUID, actor, decision, claim, outcome and timestamps in audit records, without secrets or file contents.

Acceptance requires backend tests for permission and ownership loss, approval expiry, replay and claim races, plus a deployment-account test of sandbox containment and crash reconciliation. This design does not change the existing OpenAPI contract.
