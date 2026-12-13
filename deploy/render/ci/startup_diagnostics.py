"""Emit only fixed startup events and safe local readiness summaries in CI."""

import http.client
import json
import re
import socket
import sys


TIMESTAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z")
EVENTS = (
    ("Spring JVM startup", r"Starting AgentShieldApplication"),
    ("Tomcat initialized", r"Tomcat initialized with port"),
    ("Hikari pool starting", r"HikariPool-\d+ - Starting"),
    ("Hikari pool started", r"HikariPool-\d+ - Start completed"),
    ("Flyway connected to PostgreSQL", r"FlywayExecutor.*Database:"),
    ("Flyway validated migrations", r"Successfully validated \d+ migrations?"),
    ("Flyway applying migration", r"Migrating schema"),
    ("Flyway migration phase complete", r"Successfully applied \d+ migrations?|Schema .* is up to date"),
    ("Hibernate persistence initialized", r"Initialized JPA EntityManagerFactory"),
    ("Tomcat listening", r"Tomcat started on port"),
    ("Spring context started", r"Started AgentShieldApplication"),
    ("Spring application failed", r"Application run failed|APPLICATION FAILED TO START"),
    ("Spring bootstrap configuration failed", r"bootstrap (?:credentials|email|account)|refusing to add a second bootstrap account"),
    ("Flyway failed", r"Flyway(?:Migrate|Validate)?Exception|Migration of schema .* failed"),
    ("Database TLS certificate verification failed", r"SSLHandshakeException|PKIX path building failed|certificate verify failed"),
    ("Database authentication failed", r"password authentication failed|role .* is not permitted to log in"),
    ("Database connection failed", r"Connection to .* refused|Unable to obtain connection from database|UnknownHostException"),
    ("Nginx configuration or startup error", r"\[emerg\]|Nginx exited with status"),
    ("MCP process exited", r"MCP exited with status"),
    ("Spring process exited", r"Spring Boot exited with status"),
    ("Supervisor configuration rejected", r"Deployment configuration error:"),
    ("Supervisor process startup or bind error", r"A deployment process could not start or bind"),
    ("PostgreSQL ready to accept connections", r"database system is ready to accept connections"),
    ("PostgreSQL shutting down", r"database system is shut down"),
)
EVENTS = [(label, re.compile(pattern, re.IGNORECASE)) for label, pattern in EVENTS]


def log_events(lines):
    """Discard raw text, even when matching a known startup event."""
    found = False
    for line in lines:
        timestamp, _, message = line.partition(" ")
        if not TIMESTAMP.fullmatch(timestamp):
            continue
        for label, pattern in EVENTS:
            if pattern.search(message):
                print(f"{timestamp} {label}")
                found = True
    if not found:
        print("No recognized startup events in recent logs.")


def connection_result(error):
    if isinstance(error, TimeoutError):
        return "timeout"
    if isinstance(error, ConnectionRefusedError):
        return "connection refused"
    return "connection error"


def http_status(port, path):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", path)
        response = conn.getresponse()
        result = f"HTTP {response.status}"
        body = response.read(2048)
        if path == "/healthz":
            state = {b"ready\n": "ready", b"starting\n": "starting"}.get(body, "unexpected body")
            return f"{result}, {state}"
        try:
            payload = json.loads(body)
        except ValueError:
            return f"{result}, unexpected body"
        if isinstance(payload, dict) and payload.get("code") == "UNAUTHENTICATED":
            return f"{result}, UNAUTHENTICATED"
        return f"{result}, unexpected API code"
    except (OSError, http.client.HTTPException) as error:
        return connection_result(error)
    finally:
        conn.close()


def service_status():
    print(f"Nginx public /healthz: {http_status(10000, '/healthz')}")
    print(f"Supervisor loopback /healthz: {http_status(8090, '/healthz')}")
    print(f"Spring loopback /api/policies: {http_status(8080, '/api/policies')}")
    try:
        with socket.create_connection(("127.0.0.1", 8765), timeout=2):
            print("MCP loopback: TCP listening")
    except OSError as error:
        print(f"MCP loopback: {connection_result(error)}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--logs"]:
        log_events(sys.stdin)
    elif sys.argv[1:] == ["--services"]:
        service_status()
    else:
        raise SystemExit("Expected --logs or --services")
