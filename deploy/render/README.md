# Phase 51 · Render and Neon cloud deployment

This branch packages the canonical platform from release commit `e00d85f06da72c3a4ecb60133e51bf45752d56fc`. Its first public deploy requires separate approval. The existing Windows demonstration and database are separate.

## Architecture and free-tier gate

Render terminates public HTTPS. In the web container, one Nginx worker listens on `0.0.0.0:$PORT` and publishes the API and the explicit MCP/OAuth routes. Spring Boot stays on `127.0.0.1:8080`. The existing MCP adapter stays on `127.0.0.1:8765` and calls Spring through its existing exact loopback URL. PostgreSQL lives in Neon. A separate Render Static Site serves the React build, with a catch-all rewrite to `/index.html`.

The cloud launcher disables the controlled-file worker and denies controlled-file REST writes at the edge. Backend-authorized read views can still show that the worker is unavailable. The MCP catalog contains only `run_synthetic_scenario`, `request_status`, and `execute_authorized`. Existing application source and Windows launchers are reused.

Render Free provides 512 MB RAM and 0.1 CPU. These are planning estimates, in MiB.

| Component | Working estimate |
| --- | --- |
| Spring Boot JVM with 144 MiB heap cap | 220–320 |
| Python MCP adapter before OAuth work | 45–85 |
| Nginx and Python supervisor | 15–30 |
| Two simultaneous scrypt checks | Approximately 32 extra |
| Up to four short-lived Python gateway workers | 40–100 extra |

The combined peak can exceed the free-tier ceiling. The JVM flags constrain several allocations and do not cap total container use. Require a measured cold start, both OAuth connections, authenticated tool discovery, and at least representative concurrent read-only activity under a 512 MiB, 0.1 CPU cgroup. Use the isolated TLS PostgreSQL fixture for that check. Record peak memory, OOM events and startup time. Accept a repeatable peak of at most 450 MiB with no OOM or readiness instability and comfortable startup headroom. There is no approved paid fallback. [Render compute plans](https://render.com/docs/compute-plans)

Render Free sleeps after 15 minutes idle and can take about one minute to wake. This release keeps OAuth registrations, refresh-token tracking, and quotas in MCP process memory. Stable URLs survive; process-local OAuth state can be lost on a restart or sleep. A signing key alone cannot restore it. Run one MCP replica and plan to wake the service and reconnect before a demonstration. Monitor free-tier build minutes, bandwidth and instance hours. Use a spend limit of zero where available or keep the workspace without a payment method to avoid billed overages. [Render Free limits](https://render.com/docs/free) · [Neon Free limits](https://neon.com/docs/introduction/plans)

## 1. Neon - provisioned

The operator verified direct TLS authentication as the restricted database owner, `agentshield_app`, on the new Neon Free PostgreSQL 16.16 project. In **Connect**, use its direct hostname with pooling off. After approval, enter these values in Render Environment:

```text
DB_URL=jdbc:postgresql://<neon-direct-host>:5432/agentshield?sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory
DB_USER=agentshield_app
DB_PASSWORD=<private, set only in Render>
```

Keep the endpoint-specific configuration in Render. The isolated CI job uses its own credentials and TLS database. Spring runs Flyway V1-V5 with a Hikari connection pool capped at three. Check the migration history after the first Render startup.

## 2. Render Web Service · after the container gate

In **New → Web Service**, connect the private GitHub repository `RohitM2005/AgentShield` and branch `deployment/temporary-cloud`. Use a Free workspace and Free instance. Settings:

| Setting | Value |
| --- | --- |
| Service name | `agentshield-gateway` if available. Record Render's assigned URL. |
| Runtime | Docker |
| Root directory | Repository root, leave blank |
| Dockerfile and build context | `./Dockerfile` and `.` |
| Docker command | Use the image entry point |
| Instance | Free, one instance |
| Region | Closest available region to the existing Neon endpoint |
| Auto-deploy | Off |
| Health check path | `/healthz` |
| Persistent disks, domains | None |
| Port and external URL | Use Render's assigned `PORT` and `RENDER_EXTERNAL_URL` |

Set `AGENTSHIELD_CLOUD_PHASE=bootstrap` and `CORS_ALLOWED_ORIGIN=https://unconfigured.invalid` initially. Set `DB_URL`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET_BASE64`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_APPROVER_EMAIL` and `BOOTSTRAP_APPROVER_PASSWORD` directly in **Environment**. Generate the JWT key from at least 32 random bytes in Base64. Use distinct account emails and strong, distinct passwords. Store them in an approved password manager and enter them directly into Render. The bootstrap phase keeps public MCP closed while Spring initializes the database and accounts. Do not add tokens to build arguments, Git, screenshots or frontend variables. [Render web services](https://render.com/docs/web-services) · [Render default environment variables](https://render.com/docs/environment-variables)

## 3. Render Static Site

In **New → Static Site**, select the same repository and deployment branch. Use `agentshield-web` if available, root `frontend`, build `npm ci && npm run build`, publish `dist`, auto-deploy Off. Set:

```text
NODE_VERSION=24.12.0
VITE_API_MODE=live
VITE_API_BASE_URL=https://<assigned-gateway-host>/api
VITE_APPROVED_LIVE_API_ORIGIN=https://<assigned-gateway-host>
```

Set a **Rewrite** from `/*` to `/index.html`. Set Web Service `CORS_ALLOWED_ORIGIN` to the exact assigned Static Site HTTPS origin, with no trailing slash. The app already enforces its approved API origin. Confirm the homepage and direct navigation to `/login` and protected routes. [Render Blueprint settings](https://render.com/docs/blueprint-spec)

## 4. Agent provisioning and MCP cutover

1. After bootstrap and CORS are verified, sign in as ADMIN. Register two new cloud-only agents with distinct names and save the one-time keys immediately in the private secret store. Use independent agent UUIDs for ChatGPT and Claude. Ordinary registrations intentionally start with zero permissions.
2. Only on the new Neon database, apply the release's exact six canonical synthetic action/resource grants through `backend/scripts/provision-demo-agent.sql`, once per approved UUID. Use the restricted Neon owner account and `psql -W`. Use the verified direct TLS connection settings with `dbname=agentshield user=agentshield_app`, and append `-v agent_id=<cloud-agent-uuid> -f backend/scripts/provision-demo-agent.sql`. Neither the API keys nor the database password belong in the SQL command or Git. Verify both agents are active and have the intended six grants.
3. In the Render Web Service **Environment**, set the values below. Use separate ChatGPT and Claude operator passphrases and keys. Generate the OAuth signing key as 32 random bytes encoded as 64 hexadecimal characters. Enable Claude only after its distinct identity is provisioned and approved. Use the separate Render Static Site origin for CORS. The launcher derives the public OAuth issuer and resource from `RENDER_EXTERNAL_URL` and retains existing PKCE, scope, rate-limiting and approval behavior.

| Variable | Value |
| --- | --- |
| `AGENTSHIELD_CLOUD_PHASE` | `serve` |
| `AGENTSHIELD_API_KEY` | ChatGPT agent key |
| `AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET` | ChatGPT operator passphrase |
| `AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX` | Private OAuth signing key |
| `AGENTSHIELD_MCP_CLAUDE_ENABLED` | `true` once Claude is ready, otherwise `false` |
| `AGENTSHIELD_MCP_CLAUDE_API_KEY` | Distinct Claude agent key when enabled |
| `AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET` | Distinct Claude operator passphrase when enabled |
| `AGENTSHIELD_MCP_SESSION_MAX_REQUESTS` | Optional. Keep the approved default of `30`. |

After an approved manual deploy, the MCP URL becomes `https://<assigned-gateway-host>/mcp`. Check an unauthenticated 401 with the correct resource challenge and both OAuth metadata endpoints, then verify sign-in, agent permissions and authenticated `initialize` and `tools/list` in ChatGPT and Claude. Verify that the three canonical tools are listed. A fresh proposal or approval still requires an explicit operator action.

## Approval checkpoint

The [GitHub Actions container gate](../../.github/workflows/render-container-check.yml) builds the actual Docker image and starts it under a verified 512 MiB memory limit, zero swap, and 0.1 CPU. A stop-on-failure threshold requires at most 450 MiB of measured cgroup peak memory and zero OOM events. An isolated TLS PostgreSQL 16.16 container, fresh test roles and temporary secrets stay on an internal Docker network. The gate checks Flyway V1–V5, TLS sessions, proxy routing, both OAuth clients, exact tool discovery and concurrent read-only status calls. It does not use the real Neon project or deploy anything.

Before pushing the deployment branch, verify the private repository has enough included standard-runner compute in GitHub Billing and that overages are disabled or blocked. The first approved push of the deployment branch triggers the job. No change to the default branch is required. The existing local stack is outside this check. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)


The next step is to confirm included GitHub Actions compute and blocked overages, then obtain approval for the triggering push. Do not create a Render service or start a deploy until the Linux image, resource envelope, TLS connectivity and stage-specific health checks are verified and the user approves public deployment.
