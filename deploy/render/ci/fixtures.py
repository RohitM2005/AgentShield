"""Write disposable CI credentials without sending their values to stdout."""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import secrets
import sys

directory = Path(sys.argv[1])
secret = lambda: secrets.token_urlsafe(32)
chat_key, claude_key = secret(), secret()
db_password = secrets.token_hex(32)
admin_email = "admin@agentshield-ci.invalid"
admin_password = secret()
chat_password, claude_password = secret(), secret()
system_host = "https://agentshield-private-check.onrender.com"
values = dict(
    AGENTSHIELD_CLOUD_PHASE="serve", RENDER_EXTERNAL_URL=system_host,
    CORS_ALLOWED_ORIGIN="https://agentshield-private-front-check.onrender.com",
    DB_URL="jdbc:postgresql://pg-ci.neon.tech/agentshield?sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory",
    DB_USER="agentshield_app", DB_PASSWORD=db_password,
    JWT_SECRET_BASE64=b64encode(secrets.token_bytes(32)).decode(),
    BOOTSTRAP_ADMIN_EMAIL=admin_email, BOOTSTRAP_ADMIN_PASSWORD=admin_password,
    BOOTSTRAP_APPROVER_EMAIL="approver@agentshield-ci.invalid", BOOTSTRAP_APPROVER_PASSWORD=secret(),
    AGENTSHIELD_API_KEY=chat_key, AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET=chat_password,
    AGENTSHIELD_MCP_CLAUDE_ENABLED="true", AGENTSHIELD_MCP_CLAUDE_API_KEY=claude_key,
    AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET=claude_password, AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX=secrets.token_hex(32),
)


def write_env(name, entries):
    (directory / name).write_text("".join(f"{key}={value}\n" for key, value in entries.items()), encoding="ascii")


write_env("app.env", values)
write_env("db.env", dict(POSTGRES_USER="ci_owner", POSTGRES_PASSWORD=secret(), POSTGRES_DB="postgres",
                          POSTGRES_HOST_AUTH_METHOD="scram-sha-256"))
write_env("probe.env", dict(CI_ADMIN_EMAIL=admin_email, CI_ADMIN_PASSWORD=admin_password,
    CI_CHATGPT_OAUTH=chat_password, CI_CLAUDE_OAUTH=claude_password, CI_PUBLIC_ORIGIN=system_host,
    CI_FRONTEND_ORIGIN=values["CORS_ALLOWED_ORIGIN"]))
agent_hashes = [sha256(k.encode("ascii")).hexdigest() for k in (chat_key, claude_key)]
(directory / "provision.sql").write_text(
    f"CREATE ROLE agentshield_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '{db_password}';\n"
    "CREATE DATABASE agentshield OWNER agentshield_app;\n", encoding="ascii")
# Inserted into the isolated database only after Flyway has created the tables.
(directory / "agents.sql").write_text(
    "INSERT INTO agents(id,agent_code,name,status,api_key_hash) VALUES\n"
    f"('00000000-0000-4000-8000-000000000111','AGENT-CI-CHATGPT','CI ChatGPT','ACTIVE','{agent_hashes[0]}'),\n"
    f"('00000000-0000-4000-8000-000000000222','AGENT-CI-CLAUDE','CI Claude','ACTIVE','{agent_hashes[1]}');\n"
    "INSERT INTO agent_permissions(agent_id,action,resource_id) VALUES\n"
    "('00000000-0000-4000-8000-000000000111','READ_CUSTOMERS','customers-db'),\n"
    "('00000000-0000-4000-8000-000000000222','READ_CUSTOMERS','customers-db');\n", encoding="ascii")
