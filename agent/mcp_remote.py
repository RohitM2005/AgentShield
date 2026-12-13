"""Authenticated Streamable HTTP remote MCP adapter reusing local Phase 48.2 workflow and workers."""

from __future__ import annotations

import asyncio
from collections import deque
from contextlib import closing
from dataclasses import dataclass, field, replace
import hmac
from http.client import HTTPConnection, HTTPException
import json
import logging
import math
import os
import re
import secrets
import sys
import time
from typing import Any
from urllib.parse import urlsplit

import httpx2
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route
from starlette.types import ASGIApp, Message, Receive, Scope, Send
import uvicorn

from mcp import types
from mcp.server.auth.handlers.metadata import MetadataHandler
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.auth.provider import ProviderTokenVerifier
from mcp.server.auth.routes import (
    build_metadata,
    build_resource_metadata_url,
    cors_middleware,
    create_protected_resource_routes,
)
from mcp.server.auth.settings import AuthSettings, ClientRegistrationOptions, RevocationOptions
from mcp.server.lowlevel.server import Server
from mcp.server.transport_security import RequestBodyLimitMiddleware, TransportSecuritySettings

from agentshield_client import validate_status_response
from config import Config, ConfigError
from contract import request_id
from mcp_oauth import (
    AUTH_LOCKOUT_SECONDS,
    AUTH_MAX_FAILURES,
    MAX_CLIENTS,
    MAX_PENDING_TX,
    MAX_SCRYPT_CONCURRENCY,
    MAX_SCRYPT_QUEUE,
    REQUIRED_SCOPE,
    VALID_SCOPES,
    AgentShieldOAuthProvider,
    RemotePrincipal,
    is_allowed_redirect_uri,
)
from mcp_security import AdmissionError, CallLimits, GatewayUnavailable, LIVE_GATEWAY_URL, gateway_call, mcp_gateway_url
from mcp_server import definition
from mcp_workflow import FIXTURES, Workflow
from transport import HttpError, MAX_RESPONSE_BYTES, ProtocolError, decode_gateway_json

logger = logging.getLogger("agentshield.mcp.remote")

DEFAULT_REMOTE_HOST = "127.0.0.1"
DEFAULT_REMOTE_PORT = 8765
DISPOSABLE_PORTS = {"chatgpt-operator": 8871, "claude-operator": 8872}
MAX_REMOTE_MCP_BODY_BYTES = 16 * 1024
MAX_REMOTE_OAUTH_BODY_BYTES = 32 * 1024
MAX_REMOTE_SESSIONS = 64
REMOTE_SESSION_IDLE_SECONDS = 900.0
MAX_RATE_TRACKED_PEERS = 512
DEFAULT_SESSION_MAX_REQUESTS = 30
MAX_SESSION_MAX_REQUESTS = 200
MAX_SESSION_QUOTAS = 512
ALLOWED_CLIENT_ORIGINS = frozenset({"https://chatgpt.com", "https://claude.ai", "https://claude.com"})
SENSITIVE_EXACT_PATHS = frozenset({"/mcp", "/register", "/token", "/authorize", "/revoke"})
OAUTH_WELL_KNOWN_PATHS = frozenset(
    {
        "/.well-known/oauth-authorization-server",
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/mcp",
    }
)
STRIPPED_PROXY_HEADERS = frozenset(
    {
        b"forwarded",
        b"x-forwarded-for",
        b"x-forwarded-host",
        b"x-forwarded-port",
        b"x-forwarded-proto",
        b"x-real-ip",
        b"true-client-ip",
        b"cf-connecting-ip",
    }
)


def _verify_disposable_gateway(port: int, proof_key: str, api_key: str) -> None:
    if not re.fullmatch(r"[0-9a-f]{64}", proof_key) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", api_key):
        raise ConfigError("Public MCP requires a valid private gateway proof key and agent key for each enabled principal.")
    nonce = secrets.token_hex(32)
    message = f"agentshield-disposable-v1:{port}:{nonce}:{api_key}".encode("ascii")
    expected = hmac.digest(bytes.fromhex(proof_key), message, "sha256").hex()
    # Direct loopback connection. The request sends only a fresh challenge.
    with closing(HTTPConnection("127.0.0.1", port, timeout=2)) as connection:
        try:
            connection.request("GET", "/_disposable_identity", headers={"X-AgentShield-Challenge": nonce})
            response = connection.getresponse()
            proof = response.getheader("X-AgentShield-Proof", "")
            verified = response.status == 204 and proof.isascii() and hmac.compare_digest(proof, expected)
        except (OSError, HTTPException):
            verified = False
    if not verified:
        raise ConfigError("An enabled principal's disposable gateway could not prove its identity.")


def _validated_public_origin(raw_origin: str | None, *, host: str, port: int) -> tuple[str, list[str], list[str]]:
    """Derive canonical origin and Host/Origin allowlists purely from local explicit config."""
    if not raw_origin:
        if host not in {"127.0.0.1", "localhost"}:
            raise ConfigError("Non-loopback bind requires explicit AGENTSHIELD_MCP_PUBLIC_ORIGIN.")
        origin = f"http://{host}:{port}" if port else f"http://{host}"
        if port:
            allowed_hosts = [f"127.0.0.1:{port}", f"localhost:{port}"]
            allowed_origins = [f"http://127.0.0.1:{port}", f"http://localhost:{port}", *ALLOWED_CLIENT_ORIGINS]
        else:
            allowed_hosts = ["127.0.0.1:*", "localhost:*"]
            allowed_origins = ["http://127.0.0.1:*", "http://localhost:*", *ALLOWED_CLIENT_ORIGINS]
        return origin, allowed_hosts, allowed_origins

    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 or ch == "\\" for ch in raw_origin):
        raise ConfigError("AGENTSHIELD_MCP_PUBLIC_ORIGIN contains invalid whitespace or control characters.")

    parsed = urlsplit(raw_origin)
    try:
        origin_port = parsed.port
    except ValueError as err:
        raise ConfigError("AGENTSHIELD_MCP_PUBLIC_ORIGIN contains an invalid port.") from err

    if (
        parsed.scheme != "https"
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
        or not parsed.hostname
        or parsed.netloc.endswith(":")
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
    ):
        raise ConfigError(
            "AGENTSHIELD_MCP_PUBLIC_ORIGIN must be an HTTPS origin without userinfo, path, query, or fragment."
        )

    host_norm = parsed.hostname.lower()
    host_part = f"[{host_norm}]" if ":" in host_norm else host_norm
    canonical_netloc = f"{host_part}:{origin_port}" if origin_port is not None else host_part
    origin = f"https://{canonical_netloc}"
    allowed_hosts = [canonical_netloc]
    if host in {"127.0.0.1", "localhost"}:
        allowed_hosts.extend([f"127.0.0.1:{port}", f"localhost:{port}"] if port else ["127.0.0.1:*", "localhost:*"])
    allowed_origins = [origin, *ALLOWED_CLIENT_ORIGINS]
    return origin, allowed_hosts, allowed_origins


def _is_sensitive_no_store_path(path: str) -> bool:
    return path in SENSITIVE_EXACT_PATHS or path.startswith("/oauth/")


def _host_matches(host: str | None, allowed_hosts: list[str]) -> bool:
    if not host or any(ch.isspace() or ch in "@\\/?#" for ch in host):
        return False
    lower = host.lower()
    for pattern in allowed_hosts:
        p = pattern.lower()
        if p.endswith(":*"):
            base = p[:-2]
            if lower.startswith(base + ":") and lower[len(base) + 1 :].isdigit():
                return True
        elif lower == p:
            return True
    return False


def _origin_matches(origin: str | None, allowed_origins: list[str]) -> bool:
    if not origin:
        return True
    lower = origin.lower()
    for pattern in allowed_origins:
        p = pattern.lower()
        if p.endswith(":*"):
            base = p[:-2]
            if lower.startswith(base + ":") and lower[len(base) + 1 :].isdigit():
                return True
        elif lower == p:
            return True
    return False


class _OAuthRateLimiter:
    """Bounded global + direct-peer sliding-window limiter for public OAuth endpoints."""

    def __init__(
        self,
        *,
        global_rpm: int,
        per_ip_rpm: int,
        register_rpm: int,
        authorize_rpm: int,
        token_rpm: int,
        clock: Any = time.monotonic,
    ) -> None:
        self.global_rpm = max(1, global_rpm)
        self.per_ip_rpm = max(1, per_ip_rpm)
        self.register_rpm = max(1, register_rpm)
        self.authorize_rpm = max(1, authorize_rpm)
        self.token_rpm = max(1, token_rpm)
        self.clock = clock
        self._global_hits: deque[float] = deque()
        self._bucket_hits: dict[str, deque[float]] = {
            "register": deque(),
            "authorize": deque(),
            "token": deque(),
        }
        self._peer_hits: dict[str, deque[float]] = {}

    @staticmethod
    def _prune_window(hits: deque[float], cutoff: float) -> None:
        while hits and hits[0] <= cutoff:
            hits.popleft()

    @staticmethod
    def _retry_after(hits: deque[float], now: float) -> int:
        if not hits:
            return 1
        return max(1, math.ceil(hits[0] + 60.0 - now))

    @staticmethod
    def _endpoint_bucket(path: str, method: str) -> str | None:
        if path == "/register" and method == "POST":
            return "register"
        if path == "/authorize" or path.startswith("/oauth/"):
            return "authorize"
        if path in {"/token", "/revoke"} and method == "POST":
            return "token"
        if path in OAUTH_WELL_KNOWN_PATHS and method == "GET":
            return "discovery"
        return None

    def check_and_record(self, *, path: str, method: str, peer_ip: str) -> int | None:
        bucket_name = self._endpoint_bucket(path, method)
        if bucket_name is None:
            return None

        now = float(self.clock())
        cutoff = now - 60.0
        self._prune_window(self._global_hits, cutoff)

        if bucket_name in self._bucket_hits:
            bucket_q = self._bucket_hits[bucket_name]
            self._prune_window(bucket_q, cutoff)
            bucket_limit = getattr(self, f"{bucket_name}_rpm")
            if len(bucket_q) >= bucket_limit:
                return self._retry_after(bucket_q, now)
        else:
            bucket_q = None

        if len(self._global_hits) >= self.global_rpm:
            return self._retry_after(self._global_hits, now)

        peer_q = self._peer_hits.get(peer_ip)
        if peer_q is None:
            for stale_ip in [ip for ip, q in self._peer_hits.items() if not q or q[-1] <= cutoff]:
                self._peer_hits.pop(stale_ip, None)
            if len(self._peer_hits) >= MAX_RATE_TRACKED_PEERS:
                oldest_ip = min(self._peer_hits, key=lambda ip: self._peer_hits[ip][-1] if self._peer_hits[ip] else 0.0)
                self._peer_hits.pop(oldest_ip, None)
            peer_q = deque()
            self._peer_hits[peer_ip] = peer_q
        self._prune_window(peer_q, cutoff)
        if len(peer_q) >= self.per_ip_rpm:
            return self._retry_after(peer_q, now)

        self._global_hits.append(now)
        peer_q.append(now)
        if bucket_q is not None:
            bucket_q.append(now)
        return None


class _SessionRequestQuota:
    """Bounded per-OAuth-session tool quota to prevent unbounded persistent state growth."""

    def __init__(
        self,
        *,
        max_requests: int,
        ttl_seconds: int,
        max_entries: int = MAX_SESSION_QUOTAS,
        clock: Any = time.time,
    ) -> None:
        self.max_requests = max_requests
        self.ttl_seconds = max(60, ttl_seconds)
        self.max_entries = max(1, max_entries)
        self.clock = clock
        self._entries: dict[str, tuple[int, int]] = {}

    def admit(self, session_key: str) -> bool:
        now = int(self.clock())
        expired = [key for key, (_, exp) in self._entries.items() if exp <= now]
        for key in expired:
            self._entries.pop(key, None)
        entry = self._entries.get(session_key)
        if entry is None:
            if len(self._entries) >= self.max_entries:
                return False
            count = 0
        else:
            count = entry[0]
        if count >= self.max_requests:
            return False
        self._entries[session_key] = (count + 1, now + self.ttl_seconds)
        return True


def _base_security_headers(path: str, method: str = "GET") -> dict[str, str]:
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin" if (path == "/oauth/consent" and method == "GET") else "no-referrer",
        "X-Frame-Options": "DENY",
    }
    if _is_sensitive_no_store_path(path):
        headers["Cache-Control"] = "no-store"
        headers["Pragma"] = "no-cache"
    return headers


class _HostOriginAndSecurityHeadersMiddleware:
    """Validate Host/Origin, enforce public OAuth rate limits, and strip untrusted proxy headers."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        allowed_hosts: list[str],
        allowed_origins: list[str],
        oauth_limiter: _OAuthRateLimiter,
        local_live: bool = False,
    ) -> None:
        self.app = app
        self.allowed_hosts = allowed_hosts
        self.allowed_origins = allowed_origins
        self.oauth_limiter = oauth_limiter
        self.local_live = local_live

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        method = str(scope.get("method", "GET")).upper()
        req = Request(scope, receive)
        host = req.headers.get("host")
        if not _host_matches(host, self.allowed_hosts):
            await Response("Invalid Host header", status_code=421, headers=_base_security_headers(path, method))(
                scope, receive, send
            )
            return

        origin = req.headers.get("origin")
        if not _origin_matches(origin, self.allowed_origins):
            await Response("Invalid Origin header", status_code=403, headers=_base_security_headers(path, method))(
                scope, receive, send
            )
            return

        # Attribute rate limits solely to the direct TCP peer IP (never spoofable forwarded headers).
        client_info = scope.get("client")
        peer_ip = str(client_info[0]) if client_info and client_info[0] else "unknown"
        if self.local_live and (
            peer_ip != "127.0.0.1" or any(
                key.lower() in STRIPPED_PROXY_HEADERS or key.lower().startswith((b"cf-", b"x-forwarded-"))
                or key.lower() == b"cdn-loop" for key, _ in scope["headers"]
            )
        ):
            await Response("Live MCP requires a direct loopback client.", status_code=403,
                           headers=_base_security_headers(path, method))(scope, receive, send)
            return
        retry_after = self.oauth_limiter.check_and_record(path=path, method=method, peer_ip=peer_ip)
        if retry_after is not None:
            headers = _base_security_headers(path, method)
            headers["Retry-After"] = str(retry_after)
            await JSONResponse(
                {"error": "too_many_requests", "error_description": "OAuth endpoint rate limit exceeded."},
                status_code=429,
                headers=headers,
            )(scope, receive, send)
            return

        # Strip forwarded headers so downstream libraries never trust spoofable client claims.
        stripped_headers = [(k, v) for k, v in scope["headers"] if k.lower() not in STRIPPED_PROXY_HEADERS]
        safe_scope = {**scope, "headers": stripped_headers}

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                sensitive = _is_sensitive_no_store_path(path)
                status = int(message.get("status", 200))
                referrer_policy = b"same-origin" if (path == "/oauth/consent" and status != 302) else b"no-referrer"
                drop_names = {b"x-content-type-options", b"referrer-policy", b"x-frame-options"}
                if sensitive:
                    drop_names.update({b"cache-control", b"pragma"})
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in drop_names]
                headers.extend(
                    [
                        (b"x-content-type-options", b"nosniff"),
                        (b"referrer-policy", referrer_policy),
                        (b"x-frame-options", b"DENY"),
                    ]
                )
                if sensitive:
                    headers.extend([(b"cache-control", b"no-store"), (b"pragma", b"no-cache")])
                message = {**message, "headers": headers}
            await send(message)

        await self.app(safe_scope, receive, send_with_headers)


async def _read_live_status(identifier: str, deadline: float, *, config: Config) -> dict[str, Any]:
    identifier = request_id(identifier)
    if (config.mode != "live" or config.base_url != LIVE_GATEWAY_URL
            or asyncio.get_running_loop().time() >= deadline):
        raise GatewayUnavailable()
    headers = {"Accept": "application/json", "Accept-Encoding": "identity", "X-API-Key": config.api_key}
    try:
        async with asyncio.timeout_at(deadline):
            transport = httpx2.AsyncHTTPTransport(trust_env=False, retries=0)
            # A fresh client keeps cookies and other HTTP state out of subsequent calls.
            async with httpx2.AsyncClient(transport=transport, trust_env=False, follow_redirects=False,
                                          timeout=config.http_timeout) as client:
                async with client.stream("GET", f"{LIVE_GATEWAY_URL}/requests/{identifier}/status",
                                         headers=headers) as response:
                    if response.status_code != 200:
                        raise HttpError(response.status_code)
                    media_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                    encoding = response.headers.get("content-encoding", "identity").lower()
                    if media_type != "application/json" or encoding != "identity":
                        raise ProtocolError("The gateway returned an unexpected content type or encoding.")
                    content = bytearray()
                    async for chunk in response.aiter_raw(chunk_size=8192):
                        if len(content) + len(chunk) > MAX_RESPONSE_BYTES:
                            raise ProtocolError("The gateway response exceeded the size limit.")
                        content.extend(chunk)
                    return validate_status_response(decode_gateway_json(content), identifier)
    except (httpx2.RequestError, OSError, ProtocolError):
        raise GatewayUnavailable() from None


@dataclass
class RemoteMcpSettings:
    host: str
    port: int
    gateway_base_url: str
    public_origin: str | None
    principals: list[RemotePrincipal]
    gateway_proof_keys: dict[str, str] = field(default_factory=dict, repr=False)
    signing_key: bytes | None = None
    allow_loopback_redirects: bool = False
    http_timeout: float = 10.0
    per_principal_concurrency: int = 2
    per_principal_rpm: int = 20
    global_concurrency: int = 4
    global_rpm: int = 60
    access_token_ttl: int = 900
    refresh_token_ttl: int = 24 * 3600
    json_response: bool = True
    stateless_http: bool | None = None
    max_clients: int = MAX_CLIENTS
    max_pending_tx: int = MAX_PENDING_TX
    max_auth_failures: int = AUTH_MAX_FAILURES
    auth_lockout_seconds: int = AUTH_LOCKOUT_SECONDS
    max_scrypt_concurrency: int = MAX_SCRYPT_CONCURRENCY
    max_scrypt_queue: int = MAX_SCRYPT_QUEUE
    oauth_global_rpm: int = 120
    oauth_per_ip_rpm: int = 60
    oauth_register_rpm: int = 15
    oauth_authorize_rpm: int = 30
    oauth_token_rpm: int = 40
    oauth_clock: Any = time.time
    rate_clock: Any = time.monotonic
    mode: str = "mock"
    allow_public_live: bool = False
    session_max_requests: int = DEFAULT_SESSION_MAX_REQUESTS
    request_status_timeout: int | None = None


def create_remote_mcp_app(
    settings: RemoteMcpSettings,
) -> tuple[ASGIApp, AgentShieldOAuthProvider]:
    """Assemble the authenticated Streamable HTTP + OAuth 2.1 MCP server application."""
    if settings.host not in {"127.0.0.1", "localhost"}:
        raise ConfigError("Bind remote MCP locally on loopback behind an explicit TLS tunnel or reverse proxy.")
    if settings.allow_public_live and settings.mode != "live":
        raise ConfigError("AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE requires AGENTSHIELD_API_MODE=live.")
    if not 1 <= settings.session_max_requests <= MAX_SESSION_MAX_REQUESTS:
        raise ConfigError(f"session_max_requests must be between 1 and {MAX_SESSION_MAX_REQUESTS}.")
    public_live = settings.mode == "live" and bool(settings.public_origin) and settings.allow_public_live
    status_timeout = settings.request_status_timeout
    if status_timeout is not None and (not public_live or not 10 <= status_timeout <= 18):
        raise ConfigError("The request_status timeout must be 10–18 seconds in public-live mode.")
    local_live = settings.mode == "live" and not public_live
    if local_live and (settings.public_origin or settings.host != "127.0.0.1" or not 1 <= settings.port <= 65535):
        raise ConfigError("Live HTTP MCP requires an explicit IPv4 loopback listener and no public origin.")
    if public_live and (settings.host != "127.0.0.1" or not 1 <= settings.port <= 65535):
        raise ConfigError("Public-live HTTP MCP requires an explicit IPv4 loopback listener behind a TLS tunnel.")
    if public_live and settings.stateless_http is False:
        raise ConfigError("Public-live MCP behind a TLS tunnel requires stateless HTTP mode.")
    gateway_url = mcp_gateway_url(settings.mode, settings.gateway_base_url)

    origin, allowed_hosts, allowed_origins = _validated_public_origin(
        settings.public_origin, host=settings.host, port=settings.port
    )
    if local_live:
        allowed_hosts = [f"127.0.0.1:{settings.port}"]
        allowed_origins = [origin]
    if settings.public_origin:
        enabled = [principal for principal in settings.principals if principal.enabled]
        if public_live:
            if not enabled or settings.gateway_base_url != LIVE_GATEWAY_URL:
                raise ConfigError("Public-live MCP requires http://127.0.0.1:8080/api and an enabled principal.")
            for principal in enabled:
                api_key = principal.api_key or ""
                if (
                    not re.fullmatch(r"[!-~]{1,512}", api_key)
                    or re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", api_key)
                ):
                    raise ConfigError("Enabled principal requires a valid private agent key in public-live mode.")
                target = principal.gateway_base_url or settings.gateway_base_url
                if target != LIVE_GATEWAY_URL:
                    raise ConfigError("Enabled principal must target http://127.0.0.1:8080/api in public-live mode.")
        else:
            if not enabled or settings.gateway_base_url != "http://127.0.0.1:8871/api":
                raise ConfigError("Public MCP requires the exact disposable ChatGPT default gateway and an enabled principal.")
            for principal in enabled:
                port = DISPOSABLE_PORTS.get(principal.principal_id)
                target = principal.gateway_base_url or settings.gateway_base_url
                if port is None or target != f"http://127.0.0.1:{port}/api":
                    raise ConfigError("Enabled principal must use its exact disposable gateway URL.")
            for principal in enabled:
                _verify_disposable_gateway(
                    DISPOSABLE_PORTS[principal.principal_id],
                    settings.gateway_proof_keys.get(principal.principal_id, ""),
                    principal.api_key or "",
                )
    resource_url = f"{origin}/mcp"
    issuer_url = origin
    effective_stateless = bool(settings.public_origin) if settings.stateless_http is None else settings.stateless_http

    provider = AgentShieldOAuthProvider(
        issuer_url=issuer_url,
        resource_server_url=resource_url,
        principals=settings.principals,
        signing_key=settings.signing_key,
        allow_loopback_redirects=local_live or settings.allow_loopback_redirects,
        allow_hosted_redirects=not local_live,
        access_token_ttl=settings.access_token_ttl,
        refresh_token_ttl=settings.refresh_token_ttl,
        max_clients=settings.max_clients,
        max_pending_tx=settings.max_pending_tx,
        max_auth_failures=settings.max_auth_failures,
        auth_lockout_seconds=settings.auth_lockout_seconds,
        max_scrypt_concurrency=settings.max_scrypt_concurrency,
        max_scrypt_queue=settings.max_scrypt_queue,
        clock=settings.oauth_clock,
    )

    global_limits = CallLimits(concurrency=settings.global_concurrency, calls_per_minute=settings.global_rpm)
    session_quota = _SessionRequestQuota(
        max_requests=settings.session_max_requests,
        ttl_seconds=max(settings.refresh_token_ttl, settings.access_token_ttl),
        clock=settings.oauth_clock,
    )
    workflows: dict[str, Workflow] = {}
    status_workflows: dict[str, Workflow] = {}

    for principal in settings.principals:
        if not principal.enabled or not principal.api_key:
            continue
        principal_gateway = (mcp_gateway_url(settings.mode, principal.gateway_base_url)
                             if principal.gateway_base_url is not None else gateway_url)
        bound_config = Config(
            mode=settings.mode,
            base_url=principal_gateway,
            api_key=principal.api_key,
            poll_interval=2.0,
            poll_timeout=120.0,
            http_timeout=settings.http_timeout,
        )

        async def _bound_call(operation: str, argument: Any, deadline: float, *, cfg: Config = bound_config) -> Any:
            with global_limits.admit():
                return await gateway_call(operation, argument, deadline, config=cfg)

        limits = CallLimits(concurrency=settings.per_principal_concurrency, calls_per_minute=settings.per_principal_rpm)
        workflows[principal.principal_id] = Workflow(_bound_call, limits=limits, seconds=settings.http_timeout)
        if status_timeout is not None:
            status_config = replace(bound_config, http_timeout=status_timeout)

            async def _bound_status(operation: str, argument: str, deadline: float, *, cfg: Config = status_config) -> Any:
                if operation != "status":
                    raise GatewayUnavailable()
                with global_limits.admit():
                    return await _read_live_status(argument, deadline, config=cfg)

            status_workflows[principal.principal_id] = Workflow(_bound_status, limits=limits, seconds=status_timeout)

    identifier_schema = {
        "minLength": 36,
        "maxLength": 36,
        "format": "uuid",
        "pattern": r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$",
    }
    catalog = [
        definition(
            "run_synthetic_scenario",
            "Submit one fixed synthetic proposal. An ALLOW can execute. "
            "For PENDING, use the Approval Center and keep the request ID.",
            "scenario",
            {"enum": list(FIXTURES)},
        ),
        definition("request_status", "Read the owning agent's original request.", "requestId", identifier_schema, True),
        definition(
            "execute_authorized",
            "Check the original request and attempt its authorized synthetic effect once.",
            "requestId",
            identifier_schema,
        ),
    ]

    async def list_tools(context: Any, params: Any) -> types.ListToolsResult:
        return types.ListToolsResult(tools=catalog)

    async def call_tool(context: Any, params: Any) -> types.CallToolResult:
        token = get_access_token()
        if token is None and getattr(context, "request", None) is not None:
            user = context.request.scope.get("user")
            if isinstance(user, AuthenticatedUser):
                token = user.access_token

        principal = provider.get_principal(token.subject if token else None)
        if token is None or principal is None or not principal.enabled or REQUIRED_SCOPE not in token.scopes:
            denied = {"error": "UNAUTHORIZED"}
            return types.CallToolResult(
                content=[types.TextContent(type="text", text=json.dumps(denied))],
                structured_content=denied,
                is_error=True,
            )

        workflow = workflows.get(principal.principal_id)
        if params.name == "request_status":
            workflow = status_workflows.get(principal.principal_id, workflow)
        if workflow is None:
            denied = {"error": "GATEWAY_UNAVAILABLE"}
            return types.CallToolResult(
                content=[types.TextContent(type="text", text=json.dumps(denied))],
                structured_content=denied,
                is_error=True,
            )

        jti = (token.claims or {}).get("jti")
        family_id = getattr(provider, "_jti_to_family", {}).get(jti) if isinstance(jti, str) else None
        session_key = f"{principal.principal_id}:{token.client_id}:{family_id or jti or 'session'}"
        if not session_quota.admit(session_key):
            denied = {"error": "SESSION_QUOTA_EXCEEDED"}
            return types.CallToolResult(
                content=[types.TextContent(type="text", text=json.dumps(denied))],
                structured_content=denied,
                is_error=True,
            )

        try:
            result = await workflow.invoke(params.name, params.arguments)
        except AdmissionError:
            result = {"error": "CALL_LIMIT"}
        return types.CallToolResult(
            content=[types.TextContent(type="text", text=json.dumps(result))],
            structured_content=result,
            is_error="error" in result,
        )

    mcp_server = Server("AgentShield remote synthetic gateway", on_list_tools=list_tools, on_call_tool=call_tool)
    auth_settings = AuthSettings(
        issuer_url=issuer_url,
        resource_server_url=resource_url,
        validate_token_resource=True,
        required_scopes=[REQUIRED_SCOPE],
        client_registration_options=ClientRegistrationOptions(
            enabled=True,
            valid_scopes=list(VALID_SCOPES),
            default_scopes=[REQUIRED_SCOPE],
        ),
        revocation_options=RevocationOptions(enabled=True),
    )

    transport_security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
    )

    # RFC 9728 metadata at both root /.well-known/oauth-protected-resource and .../mcp for client compatibility.
    root_prm_route = create_protected_resource_routes(
        resource_url=resource_url,
        authorization_servers=[issuer_url],
        scopes_supported=[REQUIRED_SCOPE],
    )[0]
    alias_prm = Route(
        "/.well-known/oauth-protected-resource",
        endpoint=root_prm_route.endpoint,
        methods=["GET", "OPTIONS"],
    )

    consent_routes = [
        Route("/oauth/consent", endpoint=provider.handle_consent_get, methods=["GET"]),
        Route("/oauth/consent", endpoint=provider.handle_consent_post, methods=["POST"]),
        alias_prm,
    ]

    starlette_app = mcp_server.streamable_http_app(
        streamable_http_path="/mcp",
        json_response=settings.json_response,
        stateless_http=effective_stateless,
        max_request_body_size=MAX_REMOTE_MCP_BODY_BYTES,
        session_idle_timeout=REMOTE_SESSION_IDLE_SECONDS,
        max_sessions=MAX_REMOTE_SESSIONS,
        transport_security=transport_security,
        host=settings.host,
        auth=auth_settings,
        token_verifier=ProviderTokenVerifier(provider),
        auth_server_provider=provider,
        custom_starlette_routes=consent_routes,
        debug=False,
    )

    # Advertise supported public-client ("none") PKCE & RFC 9207 `iss` metadata using SDK helpers.
    as_metadata = build_metadata(
        auth_settings.issuer_url,
        auth_settings.service_documentation_url,
        auth_settings.client_registration_options,
        auth_settings.revocation_options,
    )
    as_metadata.token_endpoint_auth_methods_supported = ["client_secret_post", "client_secret_basic", "none"]
    as_metadata.revocation_endpoint_auth_methods_supported = ["client_secret_post", "client_secret_basic", "none"]
    as_metadata.authorization_response_iss_parameter_supported = True
    metadata_route = Route(
        "/.well-known/oauth-authorization-server",
        endpoint=cors_middleware(MetadataHandler(as_metadata).handle, ["GET", "OPTIONS"]),
        methods=["GET", "OPTIONS"],
    )
    starlette_app.router.routes = [
        metadata_route if getattr(route, "path", None) == "/.well-known/oauth-authorization-server" else route
        for route in starlette_app.router.routes
    ]

    oauth_limiter = _OAuthRateLimiter(
        global_rpm=settings.oauth_global_rpm,
        per_ip_rpm=settings.oauth_per_ip_rpm,
        register_rpm=settings.oauth_register_rpm,
        authorize_rpm=settings.oauth_authorize_rpm,
        token_rpm=settings.oauth_token_rpm,
        clock=settings.rate_clock,
    )
    limited_app = RequestBodyLimitMiddleware(starlette_app, MAX_REMOTE_OAUTH_BODY_BYTES)
    hardened_app = _HostOriginAndSecurityHeadersMiddleware(
        limited_app,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
        oauth_limiter=oauth_limiter,
        local_live=local_live,
    )
    return hardened_app, provider


def load_settings_from_env(environ: dict[str, str] | None = None) -> RemoteMcpSettings:
    """Load remote MCP configuration solely from process environment variables."""
    env = os.environ if environ is None else environ
    mode = env.get("AGENTSHIELD_API_MODE")
    raw_gateway_url = env.get("AGENTSHIELD_API_BASE_URL")
    gateway_url = mcp_gateway_url(mode, raw_gateway_url)
    host = env.get("AGENTSHIELD_MCP_REMOTE_HOST", DEFAULT_REMOTE_HOST)
    try:
        port = int(env.get("AGENTSHIELD_MCP_REMOTE_PORT", str(DEFAULT_REMOTE_PORT)))
    except ValueError as err:
        raise ConfigError("Invalid AGENTSHIELD_MCP_REMOTE_PORT.") from err
    if not 1 <= port <= 65535:
        raise ConfigError("AGENTSHIELD_MCP_REMOTE_PORT must be between 1 and 65535.")

    public_origin = env.get("AGENTSHIELD_MCP_PUBLIC_ORIGIN") or None
    allow_public_live = env.get("AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE", "false").lower() == "true"
    if allow_public_live and mode != "live":
        raise ConfigError("AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE requires AGENTSHIELD_API_MODE=live.")
    if mode == "live" and (host != "127.0.0.1" or (public_origin and not allow_public_live)):
        raise ConfigError("Live HTTP MCP requires an IPv4 loopback listener and no public origin.")
    raw_status_timeout = env.get("AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS")
    try:
        request_status_timeout = int(raw_status_timeout) if raw_status_timeout is not None else None
    except ValueError as err:
        raise ConfigError("Invalid AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS.") from err
    try:
        session_max_requests = int(
            env.get("AGENTSHIELD_MCP_SESSION_MAX_REQUESTS", str(DEFAULT_SESSION_MAX_REQUESTS))
        )
    except ValueError as err:
        raise ConfigError("Invalid AGENTSHIELD_MCP_SESSION_MAX_REQUESTS.") from err
    if not 1 <= session_max_requests <= MAX_SESSION_MAX_REQUESTS:
        raise ConfigError(
            f"AGENTSHIELD_MCP_SESSION_MAX_REQUESTS must be between 1 and {MAX_SESSION_MAX_REQUESTS}."
        )
    allow_loopback_redirects = env.get("AGENTSHIELD_MCP_ALLOW_LOOPBACK_REDIRECTS", "").lower() == "true"

    principals: list[RemotePrincipal] = []
    # Primary ChatGPT operator identity
    chatgpt_secret = env.get("AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET", "")
    chatgpt_key = env.get("AGENTSHIELD_API_KEY", "")
    if chatgpt_secret and chatgpt_key:
        principals.append(
            RemotePrincipal.from_plaintext_secret(
                principal_id="chatgpt-operator",
                provider_label="ChatGPT Plus",
                secret=chatgpt_secret,
                api_key=chatgpt_key,
                enabled=True,
            )
        )
    # Separately revocable Claude operator identity (requires its own distinct X-API-Key when enabled)
    claude_secret = env.get("AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET", "")
    claude_key = env.get("AGENTSHIELD_MCP_CLAUDE_API_KEY", "")
    claude_gateway = env.get("AGENTSHIELD_MCP_CLAUDE_API_BASE_URL") or None
    claude_enabled = env.get("AGENTSHIELD_MCP_CLAUDE_ENABLED", "false").lower() == "true"
    if claude_secret:
        principals.append(
            RemotePrincipal.from_plaintext_secret(
                principal_id="claude-operator",
                provider_label="Claude Free",
                secret=claude_secret,
                api_key=claude_key or None,
                gateway_base_url=claude_gateway,
                enabled=claude_enabled and bool(claude_key),
            )
        )

    if not principals:
        raise ConfigError("Configure at least one authorized OAuth operator principal and bound agent key.")

    signing_hex = env.get("AGENTSHIELD_MCP_JWT_SIGNING_KEY_HEX")
    signing_key = bytes.fromhex(signing_hex) if signing_hex else None
    json_response = env.get("AGENTSHIELD_MCP_JSON_RESPONSE", "true").lower() != "false"
    raw_stateless = env.get("AGENTSHIELD_MCP_STATELESS")
    stateless_http = bool(public_origin) if raw_stateless is None else raw_stateless.lower() == "true"

    return RemoteMcpSettings(
        host=host,
        port=port,
        gateway_base_url=gateway_url if mode == "live" else (raw_gateway_url if public_origin else gateway_url),
        public_origin=public_origin,
        principals=principals,
        gateway_proof_keys={
            "chatgpt-operator": env.get("AGENTSHIELD_MCP_CHATGPT_GATEWAY_PROOF_KEY", ""),
            "claude-operator": env.get("AGENTSHIELD_MCP_CLAUDE_GATEWAY_PROOF_KEY", ""),
        },
        signing_key=signing_key,
        allow_loopback_redirects=allow_loopback_redirects,
        json_response=json_response,
        stateless_http=stateless_http,
        mode=mode,
        allow_public_live=allow_public_live,
        session_max_requests=session_max_requests,
        request_status_timeout=request_status_timeout,
    )


def main() -> None:
    logging.disable(logging.CRITICAL)
    try:
        settings = load_settings_from_env()
        app, _ = create_remote_mcp_app(settings)
    except (ConfigError, ValueError) as err:
        sys.exit(f"Remote MCP configuration error: {err}")
    uvicorn.run(
        app,
        host=settings.host,
        port=settings.port,
        log_level="critical",
        access_log=False,
        proxy_headers=False,
        server_header=False,
    )


if __name__ == "__main__":
    main()
