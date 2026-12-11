# AgentShield backend

Spring Boot 3.5 / Java 21 API backed by PostgreSQL. The local API starts at `http://localhost:8080/api`.

## Start the backend locally (Windows CMD)

1. Install or select a Java 21 JDK. Confirm `java -version` reports version 21.
2. Start PostgreSQL and create a database named `agentshield` and a non-superuser login named `agentshield_app`. Make the app login the database owner so Flyway can create and update the schema.
3. Open CMD in the `backend` folder. Spring reads environment variables from the current CMD session; `.env.example` documents their names but Spring does not load that file automatically.
4. Set the local values before starting the app:

```bat
set "SERVER_PORT=8080"
set "DB_URL=jdbc:postgresql://127.0.0.1:5432/agentshield"
set "DB_USER=agentshield_app"
set "DB_PASSWORD=replace-with-your-local-database-password"
set "JWT_SECRET_BASE64=replace-with-a-private-base64-secret-of-at-least-32-bytes"
set "JWT_ISSUER=agentshield-backend"
set "JWT_AUDIENCE=agentshield-api"
set "JWT_TTL_SECONDS=3600"
set "BOOTSTRAP_ADMIN_EMAIL=admin@agentshield.local"
set "BOOTSTRAP_ADMIN_PASSWORD=replace-with-a-private-password-of-at-least-16-characters"
set "BOOTSTRAP_APPROVER_EMAIL=approver@agentshield.local"
set "BOOTSTRAP_APPROVER_PASSWORD=replace-with-a-different-private-password-of-at-least-16-characters"
set "CORS_ALLOWED_ORIGIN=http://localhost:5173"
```

Generate a fresh random JWT secret for each environment. Keep database passwords, bootstrap passwords and the JWT secret local; never commit them or paste them into chat. The bootstrap passwords must be 16–128 characters. Close and reopen the CMD window to clear its session variables.

5. Start Spring Boot. Flyway applies the database migrations automatically:

```bat
mvnw.cmd spring-boot:run
```

The Maven Wrapper downloads Maven 3.9.9 on first use, so internet access is needed. Maven dependencies may also be downloaded on the first build.

To run tests, keep PostgreSQL running and provide the same database and bootstrap environment values in CMD, then run:

```bat
mvnw.cmd test
```

`AgentShieldApplicationTests` starts the Spring application and therefore needs a reachable PostgreSQL database. The canonical hash and request-validation tests do not need database contents.

## Connect the frontend

The frontend already supports mock and live modes. In a local, ignored frontend environment file, set:

```text
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:8080/api
```

Keep `VITE_API_MODE=mock` when using the mock server on port 8081. Human dashboard requests use the short-lived JWT from login. Agent API keys belong only in the Python agent's private local environment, never in the browser.

## Grant the synthetic demo permissions

Newly registered agents intentionally have no permissions. To prepare the demo, first register an ACTIVE agent through the ADMIN endpoint and copy its UUID from the response. Keep its one-time API key private for the owning Python agent.

From the repository root, run the trusted fixture script against the local demo database, replacing the UUID with the registered agent UUID:

```powershell
psql -h 127.0.0.1 -p 5432 -U agentshield_app -d agentshield -v agent_id=22222222-2222-4222-8222-222222222222 -f backend/scripts/provision-demo-agent.sql
```

`psql` may ask for the database password. The script grants the six exact action/resource pairs in the fixture specification, only to that ACTIVE UUID. It can safely be run again. It stops if the agent has any extra grant, so inspect those grants yourself before changing them. An Observer agent should not be provisioned; it stays permission-free.

This is a trusted local database setup step, not a public API. Do not paste the one-time API key into this command, the SQL script, or Git.
