"""Render-only lifecycle and readiness for Spring Boot, MCP and Nginx."""

import base64
from dataclasses import dataclass
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path, PurePosixPath
import re
import signal
import socket
import subprocess
import sys
import tempfile
import threading
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
API_PORT = 8080
MCP_PORT = 8765
HEALTH_PORT = 8090
CLOUD_CORS_PLACEHOLDER = "https://unconfigured.invalid"
HOST_RE = re.compile(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+")
JVM_FLAGS = (
    "-Xms32m", "-Xmx144m", "-Xss512k",
    "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1",
    "-XX:MaxMetaspaceSize=128m", "-XX:ReservedCodeCacheSize=32m",
    "-XX:MaxDirectMemorySize=16m", "-Djava.awt.headless=true",
)
SPRING_ARGS = (
    "--server.address=127.0.0.1",
    "--server.port=8080",
    "--server.tomcat.threads.min-spare=2",
    "--server.tomcat.threads.max=12",
    "--server.tomcat.max-connections=80",
    "--spring.datasource.hikari.maximum-pool-size=3",
    "--spring.datasource.hikari.minimum-idle=0",
    "--spring.datasource.hikari.idle-timeout=60000",
    "--spring.datasource.hikari.connection-timeout=12000",
    "--spring.datasource.hikari.max-lifetime=300000",
    "--agentshield.controlled-files.worker-enabled=false",
)
BOOTSTRAP_FIELDS = (
    "BOOTSTRAP_ADMIN_EMAIL", "BOOTSTRAP_ADMIN_PASSWORD",
    "BOOTSTRAP_APPROVER_EMAIL", "BOOTSTRAP_APPROVER_PASSWORD",
)
SYSTEM_FIELDS = ("PATH", "JAVA_HOME", "HOME", "LANG", "LC_ALL", "TZ", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE")


class ConfigurationError(Exception):
    """An invalid setting. Messages contain names and constraints only."""


def required(environ, name):
    value = environ.get(name, "")
    if not value:
        raise ConfigurationError(f"Set {name} in the Render environment.")
    return value


def enabled(environ, name, default="false"):
    value = environ.get(name, default)
    if value not in {"true", "false"}:
        raise ConfigurationError(f"{name} must be true or false.")
    return value == "true"


def public_port(environ):
    value = environ.get("PORT", "10000")
    if not re.fullmatch(r"[0-9]{4,5}", value):
        raise ConfigurationError("PORT must be an unprivileged TCP port.")
    port = int(value)
    if not 1024 <= port <= 65535 or port in {API_PORT, MCP_PORT, HEALTH_PORT, 18012, 18013, 19099}:
        raise ConfigurationError("PORT overlaps an internal or reserved port.")
    return port


def https_origin(value, key, required_suffix=None):
    host = value.removeprefix("https://")
    if value != "https://" + host or not HOST_RE.fullmatch(host):
        raise ConfigurationError(f"{key} must be a canonical HTTPS origin with no port or path.")
    if required_suffix and not host.endswith(required_suffix):
        raise ConfigurationError(f"{key} must use the Render-assigned onrender.com hostname.")
    return value


def validate_db_url(value):
    if not value.startswith("jdbc:postgresql://"):
        raise ConfigurationError("DB_URL must be a direct Neon PostgreSQL JDBC URL.")
    try:
        parsed = urlsplit(value.removeprefix("jdbc:"))
        hostname, port = parsed.hostname or "", parsed.port
        settings = parse_qs(parsed.query, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        raise ConfigurationError("DB_URL is not a valid JDBC URL.") from None
    if (not HOST_RE.fullmatch(hostname) or not hostname.endswith(".neon.tech")
            or "-pooler." in hostname or port not in {None, 5432}
            or parsed.username is not None or parsed.password is not None or parsed.fragment
            or not re.fullmatch(r"/[a-zA-Z0-9_-]+", parsed.path)):
        raise ConfigurationError("Use the direct Neon hostname and database, with credentials in DB_USER and DB_PASSWORD.")
    if settings != {"sslmode": ["verify-full"], "sslfactory": ["org.postgresql.ssl.DefaultJavaSSLFactory"]}:
        raise ConfigurationError("DB_URL must use sslmode=verify-full and the Java default SSL factory.")


def require_agent_key(environ, name):
    key = required(environ, name)
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", key):
        raise ConfigurationError(f"{name} must be the issued AgentShield agent key.")
    return key


def operator_secret(environ, name):
    secret = required(environ, name)
    if len(secret) < 16 or len(secret) > 128:
        raise ConfigurationError(f"{name} must be 16 to 128 characters.")
    return secret


@dataclass(frozen=True)
class Settings:
    port: int
    origin: str
    spring_environment: dict
    mcp_environment: dict | None
    system_environment: dict


def configuration(environ):
    port = public_port(environ)
    phase = environ.get("AGENTSHIELD_CLOUD_PHASE", "bootstrap")
    if phase not in {"bootstrap", "serve"}:
        raise ConfigurationError("AGENTSHIELD_CLOUD_PHASE must be bootstrap or serve.")
    origin = https_origin(required(environ, "RENDER_EXTERNAL_URL"), "RENDER_EXTERNAL_URL", ".onrender.com")
    cors = https_origin(required(environ, "CORS_ALLOWED_ORIGIN"), "CORS_ALLOWED_ORIGIN")
    if phase == "serve" and (cors == CLOUD_CORS_PLACEHOLDER or cors == origin or not cors.endswith(".onrender.com")):
        raise ConfigurationError("Set CORS_ALLOWED_ORIGIN to the separate Render Static Site origin before serve mode.")

    system = {name: environ[name] for name in SYSTEM_FIELDS if name in environ}
    spring = system | {name: required(environ, name) for name in ("DB_URL", "DB_USER", "DB_PASSWORD", "JWT_SECRET_BASE64")}
    validate_db_url(spring["DB_URL"])
    try:
        signing_bytes = base64.b64decode(spring["JWT_SECRET_BASE64"], validate=True)
    except ValueError:
        raise ConfigurationError("JWT_SECRET_BASE64 must decode to at least 32 bytes.") from None
    if len(signing_bytes) < 32:
        raise ConfigurationError("JWT_SECRET_BASE64 must decode to at least 32 bytes.")
    spring["CORS_ALLOWED_ORIGIN"] = cors

    bootstrap = {name: environ.get(name, "") for name in BOOTSTRAP_FIELDS}
    if phase == "bootstrap" or any(bootstrap.values()):
        if not all(bootstrap.values()):
            raise ConfigurationError("Supply all four initial ADMIN and APPROVER variables together.")
        emails = (bootstrap["BOOTSTRAP_ADMIN_EMAIL"], bootstrap["BOOTSTRAP_APPROVER_EMAIL"])
        passwords = (bootstrap["BOOTSTRAP_ADMIN_PASSWORD"], bootstrap["BOOTSTRAP_APPROVER_PASSWORD"])
        if emails[0].casefold() == emails[1].casefold() or passwords[0] == passwords[1]:
            raise ConfigurationError("Set separate ADMIN and APPROVER identities and passwords.")
        if any(not 16 <= len(password) <= 128 for password in passwords):
            raise ConfigurationError("Initial account passwords must be 16 to 128 characters.")
        spring.update(bootstrap)

    if phase == "bootstrap":
        return Settings(port, origin, spring, None, system)

    chatgpt_key = require_agent_key(environ, "AGENTSHIELD_API_KEY")
    chatgpt_secret = operator_secret(environ, "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET")
    signing = required(environ, "AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX")
    if not re.fullmatch(r"[a-fA-F0-9]{64}", signing):
        raise ConfigurationError("AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX must be 32 bytes in hexadecimal.")
    allow_claude = enabled(environ, "AGENTSHIELD_MCP_CLAUDE_ENABLED")
    quota = environ.get("AGENTSHIELD_MCP_SESSION_MAX_REQUESTS", "30")
    if not re.fullmatch(r"[1-9][0-9]{0,2}", quota) or int(quota) > 200:
        raise ConfigurationError("AGENTSHIELD_MCP_SESSION_MAX_REQUESTS must be in the adapter's supported 1–200 range.")
    mcp = system | dict(
        AGENTSHIELD_API_MODE="live",
        AGENTSHIELD_API_BASE_URL="http://127.0.0.1:8080/api",
        AGENTSHIELD_API_KEY=chatgpt_key,
        AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE="true",
        AGENTSHIELD_MCP_PUBLIC_ORIGIN=origin,
        AGENTSHIELD_MCP_REMOTE_HOST="127.0.0.1",
        AGENTSHIELD_MCP_REMOTE_PORT=str(MCP_PORT),
        AGENTSHIELD_MCP_ALLOW_LOOPBACK_REDIRECTS="false",
        AGENTSHIELD_MCP_JSON_RESPONSE="true",
        AGENTSHIELD_MCP_STATELESS="true",
        AGENTSHIELD_MCP_SESSION_MAX_REQUESTS=quota,
        AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS="18",
        AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX=signing,
        AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET=chatgpt_secret,
        AGENTSHIELD_MCP_CLAUDE_ENABLED="true" if allow_claude else "false",
    )
    if allow_claude:
        claude_key = require_agent_key(environ, "AGENTSHIELD_MCP_CLAUDE_API_KEY")
        claude_secret = operator_secret(environ, "AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET")
        if chatgpt_key == claude_key or chatgpt_secret == claude_secret:
            raise ConfigurationError("Configure distinct ChatGPT and Claude agent keys and OAuth passphrases.")
        mcp.update(AGENTSHIELD_MCP_CLAUDE_API_KEY=claude_key, AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET=claude_secret)
    return Settings(port, origin, spring, mcp, system)


def nginx_configuration(template, run_dir, settings):
    directory = PurePosixPath(run_dir)
    if not directory.is_absolute() or not re.fullmatch(r"/[a-zA-Z0-9_./-]+", str(directory)):
        raise ConfigurationError("Use a simple absolute Linux runtime directory.")
    route = f"proxy_pass http://127.0.0.1:{MCP_PORT};" if settings.mcp_environment else "return 503;"
    return template.replace("@RUN_DIR@", str(directory)).replace("@PORT@", str(settings.port)).replace("@MCP_ROUTE@", route)


def http_ready(port, path, expected, body_code=None):
    connection = HTTPConnection("127.0.0.1", port, timeout=0.9)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        return response.status == expected and (body_code is None or json.loads(response.read(2048)).get("code") == body_code)
    except (OSError, HTTPException, ValueError):
        return False
    finally:
        connection.close()


def ready(settings, spring_ready_file):
    if not spring_ready_file.is_file():
        return False
    # The protected route tests actual API readiness without credentials or a database query.
    if not http_ready(API_PORT, "/api/policies", 401, "UNAUTHENTICATED"):
        return False
    if settings.mcp_environment is not None:
        try:
            with socket.create_connection(("127.0.0.1", MCP_PORT), timeout=0.7):
                pass
        except OSError:
            return False
    return True


def health_handler(settings, spring_ready_file):
    class Health(BaseHTTPRequestHandler):
        def do_GET(self):
            response = ready(settings, spring_ready_file) if self.path == "/healthz" else None
            status = 200 if response is True else 503 if response is False else 404
            body = {200: b"ready\n", 503: b"starting\n", 404: b"not found\n"}[status]
            self.send_response(status)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass
    return Health


def shutdown(children):
    for _, child in reversed(children):
        if child.poll() is None:
            child.terminate()
    for _, child in children:
        try:
            child.wait(timeout=7)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def serve(settings):
    stopping = threading.Event()
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, lambda *_: stopping.set())
    children = []
    with tempfile.TemporaryDirectory(prefix="agentshield-render-", dir="/tmp") as runtime:
        config_path = Path(runtime) / "nginx.conf"
        spring_ready_file = Path(runtime) / "spring.ready"
        template = (ROOT / "nginx.conf.template").read_text(encoding="utf-8")
        config_path.write_text(nginx_configuration(template, runtime, settings), encoding="utf-8")
        with HTTPServer(("127.0.0.1", HEALTH_PORT), health_handler(settings, spring_ready_file)) as health:
            thread = threading.Thread(target=health.serve_forever, daemon=True)
            thread.start()
            try:
                children.append(("Spring Boot", subprocess.Popen(
                    ["java", *JVM_FLAGS, "-jar", str(ROOT / "backend.jar"), *SPRING_ARGS,
                     f"--agentshield.cloud.ready-file={spring_ready_file}"],
                    env=settings.spring_environment)))
                if settings.mcp_environment:
                    children.append(("MCP", subprocess.Popen(
                        [sys.executable, "-B", "mcp_remote.py"], cwd=ROOT / "agent",
                        env=settings.mcp_environment)))
                children.append(("Nginx", subprocess.Popen(
                    ["nginx", "-e", "stderr", "-c", str(config_path), "-g", "daemon off;"], env=settings.system_environment)))
                while not stopping.wait(0.5):
                    for name, child in children:
                        if child.poll() is not None:
                            print(f"{name} exited with status {child.returncode}.", file=sys.stderr)
                            return 1
                return 0
            finally:
                shutdown(children)
                health.shutdown()
                thread.join()


def main():
    try:
        if sys.argv[1:] == ["--healthcheck"]:
            return 0 if http_ready(public_port(os.environ), "/healthz", 200) else 1
        return serve(configuration(os.environ))
    except ConfigurationError as error:
        print(f"Deployment configuration error: {error}", file=sys.stderr)
        return 2
    except OSError:
        print("A deployment process could not start or bind its required port.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
