# AgentShield backend

Spring Boot 3 / Java 21 API backed by PostgreSQL. The local API starts at `http://localhost:8080`; use the values in `.env.example` for local configuration.

## Grant the synthetic demo permissions

Newly registered agents intentionally have no permissions. To prepare the demo, first register an ACTIVE agent through the ADMIN endpoint and copy its UUID from the response. Keep its one-time API key private for the owning Python agent.

From the repository root, run the trusted fixture script against the local demo database, replacing the UUID with the registered agent UUID:

```powershell
psql -h 127.0.0.1 -p 5432 -U agentshield_app -d agentshield -v agent_id=22222222-2222-4222-8222-222222222222 -f backend/scripts/provision-demo-agent.sql
```

`psql` may ask for the database password. The script grants the six exact action/resource pairs in the fixture specification, only to that ACTIVE UUID. It can safely be run again. It stops if the agent has any extra grant, so inspect those grants yourself before changing them. An Observer agent should not be provisioned; it stays permission-free.

This is a trusted local database setup step, not a public API. Do not paste the one-time API key into this command, the SQL script, or Git.
