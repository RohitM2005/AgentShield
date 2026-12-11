"""OAuth 2.1 authorization server & PyJWT token verifier for the remote AgentShield MCP edge."""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import hmac
import html
import logging
import math
import re
import secrets
import time
from typing import Any
from urllib.parse import urlsplit
from uuid import uuid4

import anyio
import jwt
from pydantic import AnyHttpUrl
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse, Response

from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizationParams,
    AuthorizeError,
    OAuthAuthorizationServerProvider,
    RefreshToken,
    RegistrationError,
    TokenError,
    construct_redirect_uri,
)
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken

logger = logging.getLogger("agentshield.mcp.oauth")

REQUIRED_SCOPE = "agentshield:tools"
VALID_SCOPES = (REQUIRED_SCOPE, "offline_access")
PRINCIPAL_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{1,63}$")
MAX_CLIENTS = 64
DYNAMIC_CLIENT_IDLE_TTL_SECONDS = 1800
MAX_PENDING_TX = 256
MAX_TRACKED_TOKENS = 2048
MAX_AUTH_FAILURE_KEYS = 256
AUTH_CODE_TTL_SECONDS = 120
CONSENT_TX_TTL_SECONDS = 300
DEFAULT_ACCESS_TTL_SECONDS = 900
DEFAULT_REFRESH_TTL_SECONDS = 24 * 3600
AUTH_MAX_FAILURES = 5
AUTH_LOCKOUT_SECONDS = 60
MAX_SCRYPT_CONCURRENCY = 2
MAX_SCRYPT_QUEUE = 8

# Precomputed dummy hash so missing-principal rejections stay constant-time.
_DUMMY_SALT = b"agentshield-dummy-salt-00000001"
_DUMMY_HASH = hashlib.scrypt(b"invalid-passphrase-sentinel", salt=_DUMMY_SALT, n=16384, r=8, p=1, dklen=32)


def hash_operator_secret(secret: str, salt: bytes | None = None) -> tuple[bytes, bytes]:
    """Derive a salted scrypt digest for interactive OAuth principal verification."""
    if not isinstance(secret, str) or len(secret) < 12:
        raise ValueError("Operator OAuth secret must be at least 12 characters.")
    used_salt = secrets.token_bytes(16) if salt is None else salt
    digest = hashlib.scrypt(secret.encode("utf-8"), salt=used_salt, n=16384, r=8, p=1, dklen=32)
    return used_salt, digest


def verify_operator_secret(secret: str, salt: bytes, expected_digest: bytes) -> bool:
    derived = hashlib.scrypt(secret.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return hmac.compare_digest(derived, expected_digest)


@dataclass
class RemotePrincipal:
    """Authorized external operator principal bound server-side to one downstream agent key."""

    principal_id: str
    provider_label: str
    secret_salt: bytes = field(repr=False)
    secret_hash: bytes = field(repr=False)
    api_key: str | None = field(default=None, repr=False)
    gateway_base_url: str | None = None
    enabled: bool = True
    allowed_scopes: tuple[str, ...] = VALID_SCOPES

    def __post_init__(self) -> None:
        if not PRINCIPAL_PATTERN.fullmatch(self.principal_id):
            raise ValueError(f"Invalid principal identifier: {self.principal_id!r}")

    @classmethod
    def from_plaintext_secret(
        cls,
        *,
        principal_id: str,
        provider_label: str,
        secret: str,
        api_key: str | None,
        gateway_base_url: str | None = None,
        enabled: bool = True,
        allowed_scopes: tuple[str, ...] = VALID_SCOPES,
    ) -> RemotePrincipal:
        salt, digest = hash_operator_secret(secret)
        return cls(
            principal_id=principal_id,
            provider_label=provider_label,
            secret_salt=salt,
            secret_hash=digest,
            api_key=api_key,
            gateway_base_url=gateway_base_url,
            enabled=enabled,
            allowed_scopes=allowed_scopes,
        )


def validate_distinct_agent_bindings(principals: list[RemotePrincipal]) -> None:
    """Prevent two enabled principals from silently sharing one downstream agent X-API-Key."""
    seen_digests: dict[str, str] = {}
    for principal in principals:
        if not principal.enabled or not principal.api_key:
            continue
        digest = hashlib.sha256(principal.api_key.encode("utf-8")).hexdigest()
        existing = seen_digests.get(digest)
        if existing is not None:
            raise ValueError(
                f"Principals {existing!r} and {principal.principal_id!r} cannot silently share one X-API-Key."
            )
        seen_digests[digest] = principal.principal_id


def is_allowed_redirect_uri(uri: str, *, allow_loopback: bool, allow_hosted: bool = True) -> bool:
    """Restrict DCR redirect URIs to verified ChatGPT, Claude, or explicitly enabled loopback harnesses."""
    try:
        parsed = urlsplit(uri)
        port = parsed.port
    except ValueError:
        return False
    if parsed.username is not None or parsed.password is not None or parsed.fragment:
        return False
    host = (parsed.hostname or "").lower()
    if allow_hosted and parsed.scheme == "https" and port is None:
        if host == "chatgpt.com" and (
            parsed.path == "/connector_platform_oauth_redirect" or parsed.path.startswith("/connector/oauth/")
        ):
            return True
        if host in {"claude.ai", "claude.com"} and parsed.path == "/api/mcp/auth_callback":
            return True
        return False
    if allow_loopback and parsed.scheme == "http" and host in {"127.0.0.1", "localhost"} and port:
        return True
    return False


@dataclass
class _RegisteredClient:
    info: OAuthClientInformationFull
    is_static: bool
    created_at: float
    last_used_at: float
    last_used_seq: int
    active_grant_until: float = 0.0


@dataclass
class _AuthFailureState:
    failures: int = 0
    locked_until: float = 0.0
    last_failed_at: float = 0.0


@dataclass
class _ConsentTransaction:
    tx_id: str
    csrf_token: str
    client: OAuthClientInformationFull
    params: AuthorizationParams
    scopes: list[str]
    resource: str
    expires_at: float
    attempts: int = 0


@dataclass
class _StoredRefreshToken:
    token_hash: str
    family_id: str
    client_id: str
    subject: str
    scopes: list[str]
    resource: str
    expires_at: int
    revoked: bool = False


class AgentShieldOAuthProvider(OAuthAuthorizationServerProvider[AuthorizationCode, RefreshToken, AccessToken]):
    """Standards-aligned OAuth 2.1 provider using PyJWT RS/AS verification and scrypt principal auth."""

    def __init__(
        self,
        *,
        issuer_url: str,
        resource_server_url: str,
        principals: list[RemotePrincipal],
        signing_key: bytes | None = None,
        allow_loopback_redirects: bool = False,
        allow_hosted_redirects: bool = True,
        access_token_ttl: int = DEFAULT_ACCESS_TTL_SECONDS,
        refresh_token_ttl: int = DEFAULT_REFRESH_TTL_SECONDS,
        max_clients: int = MAX_CLIENTS,
        dynamic_client_idle_ttl: int = DYNAMIC_CLIENT_IDLE_TTL_SECONDS,
        max_pending_tx: int = MAX_PENDING_TX,
        max_auth_failures: int = AUTH_MAX_FAILURES,
        auth_lockout_seconds: int = AUTH_LOCKOUT_SECONDS,
        max_scrypt_concurrency: int = MAX_SCRYPT_CONCURRENCY,
        max_scrypt_queue: int = MAX_SCRYPT_QUEUE,
        clock: Any = time.time,
    ) -> None:
        validate_distinct_agent_bindings(principals)
        self.issuer_url = issuer_url.rstrip("/")
        self.resource_server_url = resource_server_url.rstrip("/")
        self._principals: dict[str, RemotePrincipal] = {p.principal_id: p for p in principals}
        key = signing_key if signing_key is not None else secrets.token_bytes(32)
        if len(key) < 32:
            raise ValueError("OAuth JWT signing key must be at least 32 bytes.")
        self._signing_key = key
        self.allow_loopback_redirects = allow_loopback_redirects
        self.allow_hosted_redirects = allow_hosted_redirects
        self.access_token_ttl = access_token_ttl
        self.refresh_token_ttl = refresh_token_ttl
        self.max_clients = max(1, max_clients)
        self.dynamic_client_idle_ttl = max(1, dynamic_client_idle_ttl)
        self.max_pending_tx = max(1, max_pending_tx)
        self.max_auth_failures = max(1, max_auth_failures)
        self.auth_lockout_seconds = max(1, auth_lockout_seconds)
        self.max_scrypt_concurrency = max(1, max_scrypt_concurrency)
        self.max_scrypt_queue = max(0, max_scrypt_queue)
        self.clock = clock

        self._clients: dict[str, _RegisteredClient] = {}
        self._client_seq = 0
        self._pending_tx: dict[str, _ConsentTransaction] = {}
        self._auth_codes: dict[str, AuthorizationCode] = {}
        self._refresh_by_hash: dict[str, _StoredRefreshToken] = {}
        self._jti_to_family: dict[str, str] = {}
        self._jti_exp: dict[str, int] = {}
        self._family_jtis: dict[str, set[str]] = {}
        self._revoked_families: set[str] = set()
        self._revoked_jtis: set[str] = set()
        self._principal_families: dict[str, set[str]] = {}
        self._auth_failures: dict[str, _AuthFailureState] = {}
        self._scrypt_limiter = anyio.CapacityLimiter(self.max_scrypt_concurrency)
        self._scrypt_inflight = 0

    def get_principal(self, principal_id: str | None) -> RemotePrincipal | None:
        if not principal_id:
            return None
        return self._principals.get(principal_id)

    def disable_principal(self, principal_id: str) -> None:
        """Disable a principal and revoke all active access/refresh token families issued to it."""
        principal = self._principals.get(principal_id)
        if principal is not None:
            principal.enabled = False
        for family_id in list(self._principal_families.get(principal_id, ())):
            self._revoke_family(family_id)

    def _revoke_family(self, family_id: str) -> None:
        self._revoked_families.add(family_id)
        for jti in self._family_jtis.get(family_id, ()):
            self._revoked_jtis.add(jti)
        for stored in self._refresh_by_hash.values():
            if stored.family_id == family_id:
                stored.revoked = True

    def _has_active_grants(self, client_id: str, now: float) -> bool:
        rec = self._clients.get(client_id)
        if rec is None:
            return False
        if rec.is_static or rec.active_grant_until > now:
            return True
        if any(code.client_id == client_id and code.expires_at > now for code in self._auth_codes.values()):
            return True
        if any(tx.client.client_id == client_id and tx.expires_at > now for tx in self._pending_tx.values()):
            return True
        for stored in self._refresh_by_hash.values():
            if (
                stored.client_id == client_id
                and not stored.revoked
                and stored.family_id not in self._revoked_families
                and stored.expires_at > now
            ):
                return True
        return False

    def _prune_expired(self) -> None:
        now = float(self.clock())
        expired_tx = [k for k, v in self._pending_tx.items() if v.expires_at <= now]
        for key in expired_tx:
            self._pending_tx.pop(key, None)
        expired_codes = [k for k, v in self._auth_codes.items() if v.expires_at <= now]
        for key in expired_codes:
            self._auth_codes.pop(key, None)
        expired_jtis = [jti for jti, exp in self._jti_exp.items() if exp <= now]
        for jti in expired_jtis:
            self._jti_exp.pop(jti, None)
            self._revoked_jtis.discard(jti)
            family_id = self._jti_to_family.pop(jti, None)
            if family_id is not None:
                fam_set = self._family_jtis.get(family_id)
                if fam_set is not None:
                    fam_set.discard(jti)
                    if not fam_set:
                        self._family_jtis.pop(family_id, None)
        expired_refresh = [k for k, v in self._refresh_by_hash.items() if v.expires_at <= now]
        for key in expired_refresh:
            self._refresh_by_hash.pop(key, None)
        if len(self._refresh_by_hash) > MAX_TRACKED_TOKENS:
            revoked_keys = [k for k, v in self._refresh_by_hash.items() if v.revoked]
            for key in revoked_keys[: max(0, len(self._refresh_by_hash) - MAX_TRACKED_TOKENS)]:
                self._refresh_by_hash.pop(key, None)
        expired_clients = [
            cid
            for cid, rec in self._clients.items()
            if not rec.is_static
            and (now - rec.last_used_at) >= self.dynamic_client_idle_ttl
            and not self._has_active_grants(cid, now)
        ]
        for cid in expired_clients:
            self._clients.pop(cid, None)
        stale_failures = [
            key
            for key, st in self._auth_failures.items()
            if st.locked_until <= now and (now - st.last_failed_at) >= (self.auth_lockout_seconds * 2)
        ]
        for key in stale_failures:
            self._auth_failures.pop(key, None)

    async def get_client(self, client_id: str) -> OAuthClientInformationFull | None:
        self._prune_expired()
        rec = self._clients.get(client_id)
        if rec is None:
            return None
        self._client_seq += 1
        rec.last_used_at = float(self.clock())
        rec.last_used_seq = self._client_seq
        return rec.info

    async def register_client(self, client_info: OAuthClientInformationFull) -> None:
        self._prune_expired()
        if not client_info.redirect_uris:
            raise RegistrationError(error="invalid_redirect_uri", error_description="At least one redirect_uri is required.")
        for uri in client_info.redirect_uris:
            if not is_allowed_redirect_uri(str(uri), allow_loopback=self.allow_loopback_redirects,
                                           allow_hosted=self.allow_hosted_redirects):
                raise RegistrationError(
                    error="invalid_redirect_uri",
                    error_description="Redirect URI is not in the approved ChatGPT/Claude allowlist.",
                )
        now = float(self.clock())
        if len(self._clients) >= self.max_clients:
            # Recover safely from DCR spam by evicting the oldest grantless dynamic client while
            # strictly protecting static clients and clients with active grants or flows.
            evict_candidates = sorted(
                (
                    (rec.last_used_at, rec.last_used_seq, cid)
                    for cid, rec in self._clients.items()
                    if not rec.is_static and not self._has_active_grants(cid, now)
                )
            )
            if not evict_candidates:
                raise RegistrationError(
                    error="invalid_client_metadata",
                    error_description="Client registry capacity reached by active clients.",
                )
            self._clients.pop(evict_candidates[0][2], None)

        self._client_seq += 1
        self._clients[client_info.client_id] = _RegisteredClient(
            info=client_info,
            is_static=False,
            created_at=now,
            last_used_at=now,
            last_used_seq=self._client_seq,
        )

    def register_static_client(self, client_info: OAuthClientInformationFull) -> None:
        """Register an explicitly pre-configured confidential or public OAuth client."""
        if not client_info.redirect_uris:
            raise ValueError("Pre-registered client requires at least one redirect_uri.")
        for uri in client_info.redirect_uris:
            if not is_allowed_redirect_uri(str(uri), allow_loopback=self.allow_loopback_redirects,
                                           allow_hosted=self.allow_hosted_redirects):
                raise ValueError(f"Disallowed static redirect URI: {uri}")
        now = float(self.clock())
        self._client_seq += 1
        self._clients[client_info.client_id] = _RegisteredClient(
            info=client_info,
            is_static=True,
            created_at=now,
            last_used_at=now,
            last_used_seq=self._client_seq,
        )

    async def authorize(self, client: OAuthClientInformationFull, params: AuthorizationParams) -> str:
        self._prune_expired()
        if len(self._pending_tx) >= self.max_pending_tx:
            raise AuthorizeError(error="temporarily_unavailable", error_description="Too many active consent sessions.")
        if params.resource is not None and params.resource.rstrip("/") != self.resource_server_url:
            raise AuthorizeError(error="invalid_target", error_description="Requested resource does not match MCP server.")
        requested_scopes = list(params.scopes) if params.scopes else [REQUIRED_SCOPE]
        if REQUIRED_SCOPE not in requested_scopes or not set(requested_scopes).issubset(set(VALID_SCOPES)):
            raise AuthorizeError(error="invalid_scope", error_description="Unsupported OAuth scope requested.")

        now = float(self.clock())
        rec = self._clients.get(client.client_id)
        if rec is not None:
            rec.last_used_at = now
        tx_id = secrets.token_urlsafe(24)
        csrf_token = secrets.token_urlsafe(24)
        self._pending_tx[tx_id] = _ConsentTransaction(
            tx_id=tx_id,
            csrf_token=csrf_token,
            client=client,
            params=params,
            scopes=requested_scopes,
            resource=self.resource_server_url,
            expires_at=now + CONSENT_TX_TTL_SECONDS,
        )
        return construct_redirect_uri(f"{self.issuer_url}/oauth/consent", tx=tx_id)

    def _record_auth_failure(self, failure_key: str, now: float) -> _AuthFailureState:
        state = self._auth_failures.get(failure_key)
        if state is None:
            if len(self._auth_failures) >= MAX_AUTH_FAILURE_KEYS:
                oldest_key = min(self._auth_failures, key=lambda k: self._auth_failures[k].last_failed_at)
                self._auth_failures.pop(oldest_key, None)
            state = _AuthFailureState()
            self._auth_failures[failure_key] = state
        if state.locked_until and state.locked_until <= now:
            state.failures = 0
            state.locked_until = 0.0
        state.failures += 1
        state.last_failed_at = now
        if state.failures >= self.max_auth_failures:
            state.locked_until = now + self.auth_lockout_seconds
        return state

    async def handle_consent_get(self, request: Request) -> Response:
        self._prune_expired()
        tx_id = request.query_params.get("tx", "")
        tx = self._pending_tx.get(tx_id)
        if tx is None or tx.expires_at <= self.clock():
            return HTMLResponse(
                "<!doctype html><html><body><h1>Authorization session expired or invalid.</h1></body></html>",
                status_code=400,
                headers={"Cache-Control": "no-store"},
            )
        return HTMLResponse(
            self._render_consent_page(tx, error_message=None),
            status_code=200,
            headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
        )

    async def handle_consent_post(self, request: Request) -> Response:
        self._prune_expired()
        form = await request.form()
        tx_id = str(form.get("tx", ""))
        tx = self._pending_tx.get(tx_id)
        if tx is None or tx.expires_at <= self.clock():
            return HTMLResponse(
                "<!doctype html><html><body><h1>Authorization session expired or invalid.</h1></body></html>",
                status_code=400,
                headers={"Cache-Control": "no-store"},
            )
        csrf = str(form.get("csrf_token", ""))
        if not hmac.compare_digest(csrf, tx.csrf_token):
            self._pending_tx.pop(tx_id, None)
            return HTMLResponse(
                "<!doctype html><html><body><h1>Invalid consent session token.</h1></body></html>",
                status_code=403,
                headers={"Cache-Control": "no-store"},
            )

        decision = str(form.get("decision", "deny"))
        if decision != "approve":
            self._pending_tx.pop(tx_id, None)
            url = construct_redirect_uri(
                str(tx.params.redirect_uri),
                error="access_denied",
                error_description="Operator denied MCP authorization request.",
                state=tx.params.state,
                iss=self.issuer_url,
            )
            return RedirectResponse(url=url, status_code=302, headers={"Cache-Control": "no-store"})

        principal_id = str(form.get("principal_id", "")).strip()
        passphrase = str(form.get("passphrase", ""))
        principal = self._principals.get(principal_id)
        failure_key = principal_id if principal is not None else "__unknown__"
        now = float(self.clock())

        failure_state = self._auth_failures.get(failure_key)
        if failure_state is not None and failure_state.locked_until > now:
            retry_after = max(1, math.ceil(failure_state.locked_until - now))
            return HTMLResponse(
                self._render_consent_page(
                    tx,
                    error_message="Too many failed authentication attempts. Wait for cooldown before retrying.",
                ),
                status_code=429,
                headers={"Retry-After": str(retry_after), "Cache-Control": "no-store", "Pragma": "no-cache"},
            )

        if self._scrypt_inflight >= self.max_scrypt_concurrency + self.max_scrypt_queue:
            return HTMLResponse(
                self._render_consent_page(tx, error_message="Authentication busy. Retry shortly."),
                status_code=429,
                headers={"Retry-After": "1", "Cache-Control": "no-store", "Pragma": "no-cache"},
            )

        self._scrypt_inflight += 1
        try:
            if principal is None:
                await anyio.to_thread.run_sync(
                    verify_operator_secret, passphrase, _DUMMY_SALT, _DUMMY_HASH, limiter=self._scrypt_limiter
                )
                ok = False
            else:
                ok = await anyio.to_thread.run_sync(
                    verify_operator_secret,
                    passphrase,
                    principal.secret_salt,
                    principal.secret_hash,
                    limiter=self._scrypt_limiter,
                )
        finally:
            self._scrypt_inflight -= 1

        now = float(self.clock())
        authenticated = ok and principal is not None and principal.enabled and bool(principal.api_key)
        state = None if authenticated else self._record_auth_failure(failure_key, now)
        # No await between rechecking, consuming and issuing. A denied, expired or
        # already consumed transaction cannot be revived by a queued verifier.
        if self._pending_tx.get(tx_id) is not tx or tx.expires_at <= now:
            if self._pending_tx.get(tx_id) is tx:
                del self._pending_tx[tx_id]
            return HTMLResponse(
                "<!doctype html><html><body><h1>Authorization session expired or invalid.</h1></body></html>",
                status_code=400,
                headers={"Cache-Control": "no-store"},
            )

        if state is not None:
            tx.attempts += 1
            if state.locked_until > float(self.clock()):
                self._pending_tx.pop(tx_id, None)
                retry_after = max(1, math.ceil(state.locked_until - float(self.clock())))
                return HTMLResponse(
                    "<!doctype html><html><body><h1>Too many failed authentication attempts.</h1></body></html>",
                    status_code=429,
                    headers={"Retry-After": str(retry_after), "Cache-Control": "no-store", "Pragma": "no-cache"},
                )
            if tx.attempts >= 5:
                self._pending_tx.pop(tx_id, None)
                url = construct_redirect_uri(
                    str(tx.params.redirect_uri),
                    error="access_denied",
                    error_description="Maximum authentication attempts exceeded.",
                    state=tx.params.state,
                    iss=self.issuer_url,
                )
                return RedirectResponse(url=url, status_code=302, headers={"Cache-Control": "no-store"})
            return HTMLResponse(
                self._render_consent_page(tx, error_message="Invalid operator credentials or disabled principal."),
                status_code=401,
                headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
            )

        self._auth_failures.pop(failure_key, None)

        if not set(tx.scopes).issubset(set(principal.allowed_scopes)):
            self._pending_tx.pop(tx_id, None)
            url = construct_redirect_uri(
                str(tx.params.redirect_uri),
                error="invalid_scope",
                error_description="Principal is not authorized for the requested scopes.",
                state=tx.params.state,
                iss=self.issuer_url,
            )
            return RedirectResponse(url=url, status_code=302, headers={"Cache-Control": "no-store"})

        del self._pending_tx[tx_id]
        code = secrets.token_urlsafe(32)
        code_exp = self.clock() + AUTH_CODE_TTL_SECONDS
        self._auth_codes[code] = AuthorizationCode(
            code=code,
            scopes=tx.scopes,
            expires_at=code_exp,
            client_id=tx.client.client_id,
            code_challenge=tx.params.code_challenge,
            redirect_uri=tx.params.redirect_uri,
            redirect_uri_provided_explicitly=tx.params.redirect_uri_provided_explicitly,
            resource=tx.resource,
            subject=principal.principal_id,
        )
        client_rec = self._clients.get(tx.client.client_id)
        if client_rec is not None:
            client_rec.active_grant_until = max(client_rec.active_grant_until, float(code_exp))
        redirect = construct_redirect_uri(
            str(tx.params.redirect_uri),
            code=code,
            state=tx.params.state,
            iss=self.issuer_url,
        )
        return RedirectResponse(url=redirect, status_code=302, headers={"Cache-Control": "no-store"})

    def _render_consent_page(self, tx: _ConsentTransaction, error_message: str | None) -> str:
        client_label = html.escape(tx.client.client_name or tx.client.client_id, quote=True)
        scopes_label = html.escape(" ".join(tx.scopes), quote=True)
        resource_label = html.escape(tx.resource, quote=True)
        options = "\n".join(
            f'<option value="{html.escape(p.principal_id, quote=True)}">'
            f'{html.escape(p.principal_id, quote=True)} ({html.escape(p.provider_label, quote=True)})'
            f'{" [DISABLED]" if not (p.enabled and p.api_key) else ""}</option>'
            for p in self._principals.values()
        )
        err_block = (
            f'<p role="alert" style="color:#B91C1C;font-weight:600;margin:0 0 12px 0;">{html.escape(error_message)}</p>'
            if error_message
            else ""
        )
        return f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AgentShield MCP Authorization</title>
<style>
  body{{background:#080808;color:#FFFFFF;font-family:system-ui,-apple-system,sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0;padding:16px}}
  .card{{background:#171717;border:1px solid #303030;border-radius:10px;max-width:440px;width:100%;padding:24px}}
  h1{{font-size:18px;margin:0 0 8px 0}} p,li{{color:#D9D9D6;font-size:13px;line-height:1.45}}
  label{{display:block;font-size:12px;color:#B8B8B8;margin:12px 0 4px 0}}
  select,input{{width:100%;box-sizing:border-box;padding:10px;border-radius:6px;border:1px solid #303030;background:#080808;color:#FFFFFF;font-size:14px}}
  .row{{display:flex;gap:10px;margin-top:18px}}
  button{{flex:1;padding:10px;border-radius:6px;border:1px solid #FFFFFF;font-weight:600;cursor:pointer;font-size:13px}}
  .approve{{background:#FFFFFF;color:#080808}} .deny{{background:#080808;color:#FFFFFF;border-color:#525252}}
</style></head>
<body><main class="card">
  <h1>AgentShield Remote MCP Authorization</h1>
  <p>Client <strong>{client_label}</strong> requests scoped access to synthetic governance tools at <code>{resource_label}</code>.</p>
  <p>Scope: <code>{scopes_label}</code> &middot; Read-only &amp; sandboxed scenarios only (no browser/gateway approval tool).</p>
  {err_block}
  <form method="post" action="/oauth/consent">
    <input type="hidden" name="tx" value="{html.escape(tx.tx_id, quote=True)}" />
    <input type="hidden" name="csrf_token" value="{html.escape(tx.csrf_token, quote=True)}" />
    <label for="principal_id">Authorized Operator Principal</label>
    <select id="principal_id" name="principal_id">{options}</select>
    <label for="passphrase">Operator Passphrase</label>
    <input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required />
    <div class="row">
      <button type="submit" name="decision" value="approve" class="approve">Authorize</button>
      <button type="submit" name="decision" value="deny" class="deny" formnovalidate>Deny</button>
    </div>
  </form>
</main></body></html>"""

    async def load_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: str
    ) -> AuthorizationCode | None:
        self._prune_expired()
        return self._auth_codes.get(authorization_code)

    async def exchange_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: AuthorizationCode
    ) -> OAuthToken:
        stored = self._auth_codes.pop(authorization_code.code, None)
        if stored is None or stored.client_id != client.client_id or stored.expires_at < self.clock():
            raise TokenError(error="invalid_grant", error_description="Authorization code is invalid or expired.")
        principal = self._principals.get(stored.subject or "")
        if principal is None or not principal.enabled or not principal.api_key:
            raise TokenError(error="invalid_grant", error_description="Principal is disabled or lacks agent binding.")
        if stored.resource and stored.resource.rstrip("/") != self.resource_server_url:
            raise TokenError(error="invalid_target", error_description="Resource mismatch.")
        family_id = uuid4().hex
        return self._issue_tokens(
            client_id=client.client_id,
            subject=principal.principal_id,
            scopes=stored.scopes,
            resource=self.resource_server_url,
            family_id=family_id,
        )

    def _issue_tokens(
        self, *, client_id: str, subject: str, scopes: list[str], resource: str, family_id: str
    ) -> OAuthToken:
        now = int(self.clock())
        jti = uuid4().hex
        access_exp = now + self.access_token_ttl
        payload = {
            "iss": self.issuer_url,
            "aud": resource,
            "sub": subject,
            "client_id": client_id,
            "scope": " ".join(scopes),
            "jti": jti,
            "iat": now,
            "exp": access_exp,
        }
        access_jwt = jwt.encode(payload, self._signing_key, algorithm="HS256")
        raw_refresh = secrets.token_urlsafe(32)
        refresh_hash = hashlib.sha256(raw_refresh.encode("utf-8")).hexdigest()
        self._refresh_by_hash[refresh_hash] = _StoredRefreshToken(
            token_hash=refresh_hash,
            family_id=family_id,
            client_id=client_id,
            subject=subject,
            scopes=list(scopes),
            resource=resource,
            expires_at=now + self.refresh_token_ttl,
        )
        self._jti_to_family[jti] = family_id
        self._jti_exp[jti] = access_exp
        self._family_jtis.setdefault(family_id, set()).add(jti)
        self._principal_families.setdefault(subject, set()).add(family_id)
        client_rec = self._clients.get(client_id)
        if client_rec is not None:
            client_rec.last_used_at = float(now)
            client_rec.active_grant_until = max(client_rec.active_grant_until, float(now + self.refresh_token_ttl))
        return OAuthToken(
            access_token=access_jwt,
            token_type="Bearer",
            expires_in=self.access_token_ttl,
            scope=" ".join(scopes),
            refresh_token=raw_refresh,
        )

    async def load_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: str
    ) -> RefreshToken | None:
        self._prune_expired()
        digest = hashlib.sha256(refresh_token.encode("utf-8")).hexdigest()
        stored = self._refresh_by_hash.get(digest)
        if stored is None or stored.client_id != client.client_id:
            return None
        if stored.revoked or stored.family_id in self._revoked_families:
            # Presenting an already-rotated/revoked refresh token compromises its family.
            self._revoke_family(stored.family_id)
            return None
        principal = self._principals.get(stored.subject)
        if principal is None or not principal.enabled or not principal.api_key:
            return None
        return RefreshToken(
            token=refresh_token,
            client_id=stored.client_id,
            scopes=list(stored.scopes),
            expires_at=stored.expires_at,
            resource=stored.resource,
            subject=stored.subject,
        )

    async def exchange_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: RefreshToken, scopes: list[str]
    ) -> OAuthToken:
        digest = hashlib.sha256(refresh_token.token.encode("utf-8")).hexdigest()
        stored = self._refresh_by_hash.get(digest)
        if stored is None or stored.client_id != client.client_id:
            raise TokenError(error="invalid_grant", error_description="Refresh token is invalid.")
        if stored.revoked or stored.family_id in self._revoked_families:
            # Refresh token reuse detected -> revoke entire token family immediately.
            self._revoke_family(stored.family_id)
            raise TokenError(error="invalid_grant", error_description="Refresh token has been revoked.")
        if stored.expires_at < int(self.clock()):
            raise TokenError(error="invalid_grant", error_description="Refresh token has expired.")
        principal = self._principals.get(stored.subject)
        if principal is None or not principal.enabled or not principal.api_key:
            raise TokenError(error="invalid_grant", error_description="Principal is disabled.")
        if (
            not scopes
            or REQUIRED_SCOPE not in scopes
            or not set(scopes).issubset(set(stored.scopes))
            or not set(scopes).issubset(set(principal.allowed_scopes))
        ):
            raise TokenError(
                error="invalid_scope",
                error_description=f"Requested scope must include '{REQUIRED_SCOPE}' within original grant.",
            )
        # Rotate refresh token (invalidate the prior refresh token).
        stored.revoked = True
        return self._issue_tokens(
            client_id=client.client_id,
            subject=principal.principal_id,
            scopes=list(scopes),
            resource=stored.resource,
            family_id=stored.family_id,
        )

    async def load_access_token(self, token: str) -> AccessToken | None:
        try:
            claims = jwt.decode(
                token,
                self._signing_key,
                algorithms=["HS256"],
                issuer=self.issuer_url,
                audience=self.resource_server_url,
                options={
                    "verify_exp": False,  # Checked with self.clock below so expiry tests remain deterministic.
                    "require": ["iss", "aud", "sub", "jti", "exp", "iat", "client_id", "scope"],
                },
            )
        except jwt.PyJWTError:
            return None
        exp = claims.get("exp")
        jti = claims.get("jti")
        sub = claims.get("sub")
        client_id = claims.get("client_id")
        scope_str = claims.get("scope")
        if not isinstance(exp, int) or exp < int(self.clock()):
            return None
        if not isinstance(jti, str) or jti in self._revoked_jtis:
            return None
        family_id = self._jti_to_family.get(jti)
        if family_id is not None and family_id in self._revoked_families:
            return None
        if not isinstance(sub, str) or not isinstance(client_id, str) or not isinstance(scope_str, str):
            return None
        principal = self._principals.get(sub)
        if principal is None or not principal.enabled or not principal.api_key:
            return None
        token_scopes = [part for part in scope_str.split(" ") if part]
        if not token_scopes or not set(token_scopes).issubset(set(principal.allowed_scopes)):
            return None
        return AccessToken(
            token=token,
            client_id=client_id,
            scopes=token_scopes,
            expires_at=exp,
            resource=str(claims.get("aud")),
            subject=sub,
            claims={"iss": claims.get("iss"), "jti": jti},
        )

    async def revoke_token(self, token: AccessToken | RefreshToken) -> None:
        if isinstance(token, RefreshToken):
            digest = hashlib.sha256(token.token.encode("utf-8")).hexdigest()
            stored = self._refresh_by_hash.get(digest)
            if stored is not None:
                self._revoke_family(stored.family_id)
            return
        jti = (token.claims or {}).get("jti")
        if isinstance(jti, str):
            self._revoked_jtis.add(jti)
            family_id = self._jti_to_family.get(jti)
            if family_id is not None:
                self._revoke_family(family_id)
