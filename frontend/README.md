# AgentShield Frontend (`frontend/`)

React + TypeScript + Vite + Tailwind CSS v4 interface implementing the Hybrid Monochrome Console design system (`Obsidian`/`Carbon` sidebar & technical surfaces, `Ivory`/`White` workspace, self-hosted `@fontsource/*` typography).

## Local Development (Windows Command Prompt)
1. Copy `.env.example` to `.env`:
   ```bat
   copy .env.example .env
   ```
2. Install dependencies and start the dev server (`http://localhost:5173`):
   ```bat
   npm install
   npm run dev
   ```
3. Verify production build and linter:
   ```bat
   npm run build
   npm run lint
   ```

## API destinations and credentials

JWT state is memory-only. A protected HTTP request belongs to the session active when it starts. Navigation or session changes can cancel or discard obsolete responses. A browser cancellation does not undo a change already committed by the gateway. Refresh and reconcile after an uncertain mutation.

- Use `VITE_API_MODE=mock` with `VITE_API_BASE_URL=http://127.0.0.1:8081/api`.
- Use `VITE_API_MODE=live` and an explicit loopback URL on port 8080 for local live development, for example `http://localhost:8080/api`.
- For an authorized remote live API, set `VITE_API_BASE_URL` to its HTTPS URL ending in `/api` and separately set `VITE_APPROVED_LIVE_API_ORIGIN` to its exact approved HTTPS origin (scheme, host, and port). Set the origin only after it is independently approved. The base URL may have a trailing slash. Keep credentials out of all `VITE_*` settings, which are public build inputs.

The transport constrains requests to relative paths inside the validated API base and refuses redirects. Invalid configuration blocks dispatch and reports a fixed configuration message. These checks defend against accidental destination mistakes and misuse of this client. A compromised frontend build can execute arbitrary JavaScript and requires separate build and deployment controls.

Successful responses are checked against the provisional v0.2.1 shapes before updating the UI. Registration displays an API key only after identity fields, key presence and the `no-store` directive are verified. If verification fails, close the dialog and refresh Agent Management to check whether the agent was already created. Discarding references cannot erase browser memory or undo caching that has already occurred. Keep the key in the one-time dialog and transfer it privately to the Python agent. Clipboard retention depends on the browser and operating system.

Request details label the lifecycle as inferred from the decision and current state. ADMIN can open the audit page with the validated request UUID prefilled. Audit events provide evidence of observed transitions.

## Isolated Phase 06.2 checks

From the workspace root in CMD, using the existing dependencies:

```bat
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run lint
node frontend/tests/run.mjs
node frontend/tests/browser.mjs
```

The Node runner uses the installed Vite toolchain's esbuild and the Node test runner. The browser runner uses an installed local Chromium executable with a temporary profile and a static fixture. Its API traffic is stubbed. Set `AGENTSHIELD_TEST_BROWSER` to an alternate Chromium executable if needed. The browser command uses the generated CSS and therefore follows the build.

## Pending owner browser acceptance

Use isolated synthetic fixtures or stubbed responses first. A populated developer-environment run needs separate authorization.

1. With a valid local mode, sign in as ADMIN and APPROVER separately. Navigate directly to ADMIN pages as APPROVER and verify denied views. Verify approvers can use Approval Center.
2. In Agent Management, tab through registration, status confirmation, and the one-time credential dialog. Verify focus stays inside the top dialog, Shift+Tab wraps, confirm controls receive no initial focus, and Escape or backdrop clicks respect credential acknowledgment. After closing, focus returns to the trigger or a safe page target. Verify acknowledgment and close remove the displayed key. Confirm clipboard copy with a synthetic key only.
3. In Approval Center, open Request Details and then a decision modal. Tab and Shift+Tab inside the top modal. Escape should close that modal first and return focus to the drawer. Confirm advancing or navigating away clears dialogs and restores background focus. At a phone-sized viewport, scroll the longest drawer and verify all controls remain reachable.
4. From Requests, inspect automatic, human-reviewed, rejected, blocked, failed and expired records. Automatic allowance should show no human stages. Expiry should show only the established expiry state. As ADMIN, follow the correlated audit link and verify the UUID filter, page controls and drawer. Compare status with the actual audit chronology.
5. With delayed fixture responses, navigate away or sign out during registration and approval. Sign in again and release the old result. Verify there is no obsolete key dialog, old-session 401 logout, or stale success or error notification. For an uncertain mutation, refresh its list and reconcile the authoritative state before any new attempt.
6. Review the seven populated screens with the approved synthetic scenarios. Check null-risk labels, separate decision and status badges, non-exclusive dashboard counts, read-only policy rows and the illustrative Playground CLI handoff. The automated fixture does not replace this populated browser check.
