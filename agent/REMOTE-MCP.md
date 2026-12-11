# Authenticated Remote AgentShield MCP Adapter (Phase 48.3)

This document defines the local-verified OAuth 2.1 + Streamable HTTP remote MCP adapter inside `agent/` (`agent/mcp_remote.py` and `agent/mcp_oauth.py`), reusing the Phase 48.2 workflow and worker-isolation modules (`mcp_workflow.py`, `mcp_security.py`, `mcp_server.py`).

**Current Boundary:** Local loopback verification is complete; **no ports or tunnels are exposed publicly yet**, and neither ChatGPT Plus nor Claude Free has been connected live in this phase.

---

## 1. Architecture Summary

- **Transport:** Official MCP SDK `2.3.0` Streamable HTTP (`StreamableHTTPSessionManager` over Starlette + Uvicorn), defaulting strictly to loopback bind `127.0.0.1:8765` at path `/mcp` with `AGENTSHIELD_MCP_JSON_RESPONSE=true` (returning `application/json` without SSE chunks on `POST /mcp`) and optional `AGENTSHIELD_MCP_STATELESS=true` for Quick Tunnel compatibility.
- **Disposable Gateway Helper:** `agent/remote_demo_gateway.mjs` starts an isolated synthetic-only gateway with temp SQLite storage on `127.0.0.1:8871` (or `8872` for Claude), never touching `mock-server/.local` or port `8081`.
- **Exposed Endpoints Only:**
  - `POST/GET/DELETE /mcp` (authenticated Streamable HTTP MCP transport; HTTP `401` challenge with `resource_metadata` when unauthenticated)
  - `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` (RFC 9728 Protected Resource Metadata)
  - `GET /.well-known/oauth-authorization-server` (RFC 8414 OAuth Metadata)
  - `POST /register` (RFC 7591 Dynamic Client Registration, strictly allowlisting ChatGPT & Claude callback URIs)
  - `GET /authorize` and `GET/POST /oauth/consent` (OAuth 2.1 + mandatory PKCE `S256` + operator scrypt authentication + CSRF check + RFC 9207 `iss` parameter)
  - `POST /token` (authorization code exchange + single-use refresh token rotation)
  - `POST /revoke` (RFC 7009 token & family revocation)
- **Tools Exposed:** Reuses the exact three synthetic tools (`run_synthetic_scenario`, `request_status`, `execute_authorized`). Zero approval tool, zero filesystem/shell/mail/device access.
- **Credential Separation:** External OAuth JWTs (`HS256` via `PyJWT`, audience bound to canonical `/mcp` resource URL) remain strictly separated from downstream internal AgentShield `X-API-Key` credentials, which live only inside private server process memory and ephemeral `-E -s -B` worker pipes.

---

## 2. ChatGPT vs. Claude Identity Separation Strategy

- Each remote provider uses a distinct OAuth principal (`chatgpt-operator` vs. `claude-operator`), independent operator credentials (`scrypt` hashed), independent token families, independent rate limits, and independent revocation (`disable_principal`).
- **Existing Demo Provisioner Constraint:** Because `mock-server/src/provision-demo.js` assigns the six fixture grants to **one** agent UUID per database, `mcp_remote.py` enforces `validate_distinct_agent_bindings(...)`: two enabled principals can **never** silently share one `AGENTSHIELD_API_KEY` while claiming separate audit attribution.
- **Safe Solution Without Changing OpenAPI `v0.2.1` or Populated Developer DB:**
  1. Connect **ChatGPT Plus first** bound to the single provisioned demo agent (`chatgpt-operator` enabled).
  2. Keep `claude-operator` disabled (`AGENTSHIELD_MCP_CLAUDE_ENABLED=false`) until either (a) a second isolated database / gateway instance is launched for Claude tests or (b) the target Spring Boot backend / admin grant path provisions a distinct second `ACTIVE` agent UUID with its own `X-API-Key`.

---

## 3. Windows Launch Instructions (Local Loopback Only)

From a private Windows CMD at the repository root, start the existing Python environment:

```cmd
agent\.venv\Scripts\python.exe -B
```

Enter these lines at the Python prompt. Secrets are generated or entered with hidden input and passed only in child process environments. Wait for both readiness messages before launching MCP.

```python
import getpass, os, secrets, subprocess, sys
chat_key, claude_key = (secrets.token_urlsafe(32) for _ in range(2))
chat_proof, claude_proof = (secrets.token_hex(32) for _ in range(2))
def gateway(port, key, proof):
    admin = getpass.getpass(f"Disposable {port} admin password: ")
    approver = getpass.getpass(f"Disposable {port} approver password: ")
    env = dict(os.environ, DEMO_GATEWAY_PORT=str(port), DEMO_AGENT_API_KEY=key, DEMO_GATEWAY_PROOF_KEY=proof, MOCK_JWT_SECRET=secrets.token_hex(32), MOCK_ADMIN_PASSWORD=admin, MOCK_APPROVER_PASSWORD=approver)
    return subprocess.Popen(["node", r"agent\remote_demo_gateway.mjs"], env=env, stdin=subprocess.PIPE)

chat = gateway(8871, chat_key, chat_proof)
claude = gateway(8872, claude_key, claude_proof)
```

Use distinct passwords of 12–128 characters for each gateway's admin and approver. For a local run leave the public origin blank. For a separately approved public run enter the exact assigned HTTPS origin, without a path. Public startup verifies the proof and agent key for each enabled principal before listening.

```python
origin = input("Approved HTTPS origin, or Enter for local: ").strip()
chat_oauth = getpass.getpass("ChatGPT OAuth operator passphrase: ")
claude_oauth = getpass.getpass("Claude OAuth operator passphrase: ")
env = dict(os.environ, AGENTSHIELD_API_MODE="mock", AGENTSHIELD_API_BASE_URL="http://127.0.0.1:8871/api", AGENTSHIELD_API_KEY=chat_key, AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET=chat_oauth, AGENTSHIELD_MCP_CHATGPT_GATEWAY_PROOF_KEY=chat_proof, AGENTSHIELD_MCP_CLAUDE_ENABLED="true", AGENTSHIELD_MCP_CLAUDE_API_BASE_URL="http://127.0.0.1:8872/api", AGENTSHIELD_MCP_CLAUDE_API_KEY=claude_key, AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET=claude_oauth, AGENTSHIELD_MCP_CLAUDE_GATEWAY_PROOF_KEY=claude_proof, AGENTSHIELD_MCP_REMOTE_HOST="127.0.0.1", AGENTSHIELD_MCP_REMOTE_PORT="8765", AGENTSHIELD_MCP_PUBLIC_ORIGIN=origin, AGENTSHIELD_MCP_ALLOW_LOOPBACK_REDIRECTS="false", AGENTSHIELD_MCP_JSON_RESPONSE="true", AGENTSHIELD_MCP_STATELESS="true")
subprocess.run([sys.executable, "-B", r"agent\mcp_remote.py"], env=env)
```

After stopping MCP with Ctrl+C, close each gateway's control pipe and wait for its temporary database to be removed:

```python
for process in (chat, claude):
    process.stdin.close()
    process.wait(timeout=10)

exit()
```

### Run Isolated Verification Tests
```cmd
cd agent
.venv\Scripts\python.exe -B -m unittest discover -s tests -p test_mcp_remote.py -v
```

---

## 4. Deployment Comparison: ChatGPT Native Tunnel vs. Shared HTTPS Endpoint

| Dimension | Option A: ChatGPT Native Tunnel (`tunnel_...`) | Option B: Shared HTTPS Endpoint (e.g. Cloudflare Tunnel) |
| :--- | :--- | :--- |
| **Mechanism** | OpenAI `tunnel-client` opens outbound HTTPS to `api.openai.com`, forwarding `tunnel_<id>` traffic to `http://127.0.0.1:8765/mcp` | HTTPS tunnel (`trycloudflare.com` quick tunnel or zero-cost named tunnel) fronts `http://127.0.0.1:8765` at `https://<origin>` |
| **ChatGPT Support** | Native (`Tunnel` option + `tunnel_...` field + `OAuth` visible in UI) | Native (`Server URL` + `OAuth` in Custom MCP UI) |
| **Claude Free Support** | **No** — ChatGPT-specific OpenAI tunnel protocol | **Yes** — Claude Free requires a standard `Remote MCP Server URL` (`https://.../mcp`) |
| **Account & Cost Caveats** | OpenAI docs state `tunnel-client` uses an OpenAI Platform API key with **Tunnels Read + Use** permissions (separate from ChatGPT Plus billing; platform org/billing eligibility **unverified**) | Quick HTTPS tunnel (`cloudflared tunnel --url http://127.0.0.1:8765`) targets **₹0** with zero domain purchase required *(note ephemeral URL changes per restart, requiring `AGENTSHIELD_MCP_PUBLIC_ORIGIN` update)* |
| **Security Posture** | Outbound-only to OpenAI; still enforce OAuth on `http://127.0.0.1:8765/mcp` | Outbound-only encrypted TLS edge exposing **only port 8765 MCP/OAuth routes** (`Host` allowlist locked to tunnel host; `:8081`, `:5173`, DB never exposed) |

**Shortest Safe Path:** Test **Option B (single ephemeral HTTPS tunnel + `AGENTSHIELD_MCP_PUBLIC_ORIGIN=https://...` + mandatory OAuth)** or evaluate **Option A** if Platform API tunnel permissions exist at zero cost; connect **ChatGPT Plus first** (since custom MCP + `OAuth` + `Server URL`/`Tunnel` options are confirmed), then connect **Claude Free** to the same `https://<origin>/mcp` once `claude-operator` has its own downstream agent key or isolated demo database.
