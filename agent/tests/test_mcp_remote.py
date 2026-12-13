"""End-to-end authenticated Streamable HTTP + OAuth 2.1 acceptance & security tests."""

from __future__ import annotations

import asyncio
from collections import Counter
from contextlib import AsyncExitStack, asynccontextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import socket
import sys
import threading
import time
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx2
import jwt
from mcp import ClientSession
from mcp.client.auth import OAuthClientProvider, TokenStorage
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.auth import AuthorizationCodeResult, OAuthClientInformationFull, OAuthClientMetadata, OAuthToken
import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from integration_demo import human_request
from mcp_oauth import REQUIRED_SCOPE, RemotePrincipal, is_allowed_redirect_uri
from mcp_remote import RemoteMcpSettings, _read_live_status, create_remote_mcp_app, load_settings_from_env
from mcp_security import LIVE_GATEWAY_URL, GatewayUnavailable
from config import Config, ConfigError
from tools import SCENARIOS
from transport import HttpError, MAX_RESPONSE_BYTES, ProtocolError

HERE = Path(__file__).resolve().parent


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _MemoryTokenStorage(TokenStorage):
    def __init__(self) -> None:
        self.tokens: OAuthToken | None = None
        self.client_info: OAuthClientInformationFull | None = None

    async def get_tokens(self) -> OAuthToken | None:
        return self.tokens

    async def set_tokens(self, tokens: OAuthToken) -> None:
        self.tokens = tokens

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        return self.client_info

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        self.client_info = client_info


class _HeadlessOAuthFlow:
    """Drives the real OAuth 2.1 browser consent + PKCE redirect over HTTP without mocks."""

    def __init__(self, principal_id: str, passphrase: str, decision: str = "approve") -> None:
        self.principal_id = principal_id
        self.passphrase = passphrase
        self.decision = decision
        self.callback_future: asyncio.Future[tuple[str, str | None]] | None = None
        self.last_status: int | None = None

    async def redirect_handler(self, auth_url: str) -> None:
        loop = asyncio.get_running_loop()
        self.callback_future = loop.create_future()
        async with httpx2.AsyncClient(follow_redirects=False, timeout=10.0) as client:
            r1 = await client.get(auth_url)
            if r1.status_code != 302:
                self.callback_future.set_exception(AssertionError(f"Expected 302 from /authorize, got {r1.status_code}"))
                return
            consent_url = r1.headers["location"]
            r2 = await client.get(consent_url)
            if r2.status_code != 200:
                self.callback_future.set_exception(AssertionError(f"Expected 200 from consent page, got {r2.status_code}"))
                return
            tx_match = re.search(r'name="tx"\s+value="([^"]+)"', r2.text)
            csrf_match = re.search(r'name="csrf_token"\s+value="([^"]+)"', r2.text)
            if not tx_match or not csrf_match:
                self.callback_future.set_exception(AssertionError("Missing CSRF/tx fields in consent form"))
                return
            base = f"{urlsplit(consent_url).scheme}://{urlsplit(consent_url).netloc}"
            r3 = await client.post(
                f"{base}/oauth/consent",
                data={
                    "tx": tx_match.group(1),
                    "csrf_token": csrf_match.group(1),
                    "principal_id": self.principal_id,
                    "passphrase": self.passphrase,
                    "decision": self.decision,
                },
                headers={"Origin": base},
            )
            self.last_status = r3.status_code
            if r3.status_code != 302:
                self.callback_future.set_exception(AssertionError(f"Expected 302 consent redirect, got {r3.status_code}"))
                return
            q = parse_qs(urlsplit(r3.headers["location"]).query)
            if "error" in q:
                self.callback_future.set_exception(RuntimeError(q["error"][0]))
                return
            self.callback_future.set_result(
                AuthorizationCodeResult(
                    code=q["code"][0],
                    state=q.get("state", [None])[0],
                    iss=q.get("iss", [None])[0],
                )
            )

    async def callback_handler(self) -> AuthorizationCodeResult:
        assert self.callback_future is not None
        return await self.callback_future


class _RunningRemoteServer:
    def __init__(self, app, host: str, port: int) -> None:
        config = uvicorn.Config(app, host=host, port=port, log_level="critical", access_log=False)
        self.server = uvicorn.Server(config)
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def __enter__(self) -> _RunningRemoteServer:
        self.thread.start()
        deadline = time.monotonic() + 10.0
        while not self.server.started and time.monotonic() < deadline:
            time.sleep(0.02)
        if not self.server.started:
            raise RuntimeError("Remote MCP uvicorn server failed to start.")
        return self

    def __exit__(self, *args) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=10.0)


@asynccontextmanager
async def oauth_mcp_session(
    mcp_url: str, redirect_port: int, principal_id: str, passphrase: str, *, terminate_on_close: bool = True
):
    flow = _HeadlessOAuthFlow(principal_id, passphrase)
    storage = _MemoryTokenStorage()
    metadata = OAuthClientMetadata(
        client_name="Test OAuth MCP Client",
        redirect_uris=[f"http://127.0.0.1:{redirect_port}/callback"],
        grant_types=["authorization_code", "refresh_token"],
        response_types=["code"],
        scope=REQUIRED_SCOPE,
    )
    auth = OAuthClientProvider(
        server_url=mcp_url,
        client_metadata=metadata,
        storage=storage,
        redirect_handler=flow.redirect_handler,
        callback_handler=flow.callback_handler,
    )
    session_ids: list[str] = []

    async def _capture_session(response: httpx2.Response) -> None:
        sid = response.headers.get("mcp-session-id")
        if sid:
            session_ids.append(sid)

    async with httpx2.AsyncClient(auth=auth, timeout=20.0, event_hooks={"response": [_capture_session]}) as http_client:
        async with streamable_http_client(mcp_url, http_client=http_client, terminate_on_close=terminate_on_close) as (
            read_stream,
            write_stream,
        ):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                yield session, storage, (session_ids[-1] if session_ids else None)


class RemoteMcpTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.owner_key = secrets.token_urlsafe(32)
        self.observer_key = secrets.token_urlsafe(32)
        self.chatgpt_secret = "chatgpt-op-" + secrets.token_urlsafe(18)
        self.claude_secret = "claude-op-" + secrets.token_urlsafe(18)
        self.signing_key = secrets.token_bytes(32)
        self.env = {
            "MOCK_JWT_SECRET": secrets.token_hex(32),
            "MOCK_ADMIN_PASSWORD": secrets.token_urlsafe(24),
            "MOCK_APPROVER_PASSWORD": secrets.token_urlsafe(24),
        }
        self.gateway = await asyncio.create_subprocess_exec(
            "node",
            str(HERE / "mcp_demo_gateway.mjs"),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        self.addAsyncCleanup(self._close_gateway)
        seed = {
            "digest": sha256(self.owner_key.encode()).hexdigest(),
            "observer": sha256(self.observer_key.encode()).hexdigest(),
            "env": self.env,
        }
        info = await self._control(json.dumps(seed))
        self.gateway_url = info["url"]
        self.owner_agent_id = info["owner"]
        self.admin_jwt = self._login("admin")
        self.approver_jwt = self._login("approver")

        self.port = _free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.mcp_url = f"{self.base_url}/mcp"
        self.principals = [
            RemotePrincipal.from_plaintext_secret(
                principal_id="chatgpt-operator",
                provider_label="ChatGPT Plus",
                secret=self.chatgpt_secret,
                api_key=self.owner_key,
                enabled=True,
            ),
            RemotePrincipal.from_plaintext_secret(
                principal_id="claude-operator",
                provider_label="Claude Free",
                secret=self.claude_secret,
                api_key=self.observer_key,
                enabled=True,
            ),
        ]
        settings = RemoteMcpSettings(
            host="127.0.0.1",
            port=self.port,
            gateway_base_url=self.gateway_url,
            public_origin=None,
            principals=self.principals,
            signing_key=self.signing_key,
            allow_loopback_redirects=True,
            per_principal_concurrency=2,
            per_principal_rpm=30,
            global_concurrency=4,
            global_rpm=60,
        )
        app, self.provider = create_remote_mcp_app(settings)
        self.remote_server = _RunningRemoteServer(app, "127.0.0.1", self.port)
        self.remote_server.__enter__()
        self.addCleanup(self.remote_server.__exit__, None, None, None)

    def _login(self, role: str) -> str:
        return human_request(
            self.gateway_url,
            "/auth/login",
            payload={"email": role + "@agentshield.local", "password": self.env["MOCK_" + role.upper() + "_PASSWORD"]},
        )["token"]

    async def _control(self, message: str) -> dict:
        self.gateway.stdin.write((message + "\n").encode())
        await self.gateway.stdin.drain()
        return json.loads(await asyncio.wait_for(self.gateway.stdout.readline(), 15))

    async def _close_gateway(self) -> None:
        self.gateway.stdin.close()
        await asyncio.wait_for(self.gateway.wait(), 10)
        self.assertEqual(self.gateway.returncode, 0)

    def _decide(self, request_id: str, decision: str) -> dict:
        return human_request(
            self.gateway_url,
            f"/approvals/{request_id}/decision",
            self.approver_jwt,
            {"decision": decision, "comment": "Independent remote MCP review."},
        )

    def _check_redacted(self, payload: str) -> None:
        for secret in (
            self.owner_key,
            self.observer_key,
            self.chatgpt_secret,
            self.claude_secret,
            self.signing_key.hex(),
            self.admin_jwt,
            self.approver_jwt,
            *self.env.values(),
        ):
            self.assertNotIn(secret, payload)

    async def _invoke(self, session: ClientSession, tool: str, **args) -> dict:
        result = await session.call_tool(tool, args)
        record = result.structured_content
        self.assertIsInstance(record, dict)
        self.assertEqual(json.loads(result.content[0].text), record)
        self.assertEqual(result.is_error, "error" in record)
        self.assertTrue(
            record.keys()
            <= {
                "action",
                "decision",
                "status",
                "riskScore",
                "expiresAt",
                "requestId",
                "effectType",
                "executionId",
                "simulated",
                "error",
                "message",
                "httpStatus",
                "reconciled",
            }
        )
        self._check_redacted(json.dumps(record))
        return record

    async def test_oauth_discovery_dcr_allowlist_and_rejection_controls(self) -> None:
        async with httpx2.AsyncClient(timeout=10.0) as client:
            # 1. Unauthenticated /mcp must fail closed with 401 + RFC 9728 WWW-Authenticate header.
            unauth = await client.post(self.mcp_url, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
            self.assertEqual(unauth.status_code, 401)
            self.assertIn("resource_metadata=", unauth.headers.get("www-authenticate", ""))

            # 2. Protected resource metadata & OAuth metadata documents exist and forbid arbitrary Host/Origin.
            prm = await client.get(f"{self.base_url}/.well-known/oauth-protected-resource/mcp")
            self.assertEqual(prm.status_code, 200)
            self.assertEqual(prm.json()["resource"], self.mcp_url)
            self.assertEqual(prm.json()["authorization_servers"], [self.base_url])

            asm = await client.get(f"{self.base_url}/.well-known/oauth-authorization-server")
            self.assertEqual(asm.status_code, 200)
            as_json = asm.json()
            self.assertEqual(as_json["code_challenge_methods_supported"], ["S256"])
            self.assertIn("refresh_token", as_json["grant_types_supported"])

            # 3. Host / Origin / Forwarded-header / Payload-size protections.
            bad_host = await client.get(f"{self.base_url}/.well-known/oauth-authorization-server", headers={"Host": "evil.example"})
            self.assertEqual(bad_host.status_code, 421)

            bad_origin = await client.post(
                self.mcp_url, headers={"Origin": "https://evil.example"}, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
            )
            self.assertEqual(bad_origin.status_code, 403)

            spoofed_fwd = await client.get(
                f"{self.base_url}/.well-known/oauth-protected-resource/mcp",
                headers={"X-Forwarded-Host": "attacker.example", "X-Forwarded-Proto": "https"},
            )
            self.assertEqual(spoofed_fwd.status_code, 200)
            self.assertEqual(spoofed_fwd.json()["resource"], self.mcp_url)

            # 4. DCR accepts official ChatGPT/Claude redirect URIs (in validation policy) and rejects rogue URIs.
            self.assertTrue(is_allowed_redirect_uri("https://chatgpt.com/connector_platform_oauth_redirect", allow_loopback=False))
            self.assertTrue(is_allowed_redirect_uri("https://chatgpt.com/connector/oauth/abc123", allow_loopback=False))
            self.assertTrue(is_allowed_redirect_uri("https://claude.ai/api/mcp/auth_callback", allow_loopback=False))
            self.assertFalse(is_allowed_redirect_uri("https://attacker.example/steal", allow_loopback=False))

            bad_dcr = await client.post(
                f"{self.base_url}/register",
                json={
                    "client_name": "Rogue",
                    "redirect_uris": ["https://attacker.example/callback"],
                    "grant_types": ["authorization_code"],
                    "response_types": ["code"],
                },
            )
            self.assertEqual(bad_dcr.status_code, 400)
            self.assertEqual(bad_dcr.json()["error"], "invalid_redirect_uri")

            # 5. Token rejection matrix: expired, wrong audience, wrong issuer, bad sig, missing scope.
            now = int(time.time())
            bad_tokens = [
                ("bad-sig", jwt.encode({"iss": self.base_url, "aud": self.mcp_url, "sub": "chatgpt-operator", "client_id": "c1", "scope": REQUIRED_SCOPE, "jti": "j1", "iat": now, "exp": now + 60}, secrets.token_bytes(32), algorithm="HS256")),
                ("expired", jwt.encode({"iss": self.base_url, "aud": self.mcp_url, "sub": "chatgpt-operator", "client_id": "c1", "scope": REQUIRED_SCOPE, "jti": "j2", "iat": now - 120, "exp": now - 10}, self.signing_key, algorithm="HS256")),
                ("wrong-aud", jwt.encode({"iss": self.base_url, "aud": "https://other-mcp.example/mcp", "sub": "chatgpt-operator", "client_id": "c1", "scope": REQUIRED_SCOPE, "jti": "j3", "iat": now, "exp": now + 60}, self.signing_key, algorithm="HS256")),
                ("wrong-iss", jwt.encode({"iss": "https://evil-issuer.example", "aud": self.mcp_url, "sub": "chatgpt-operator", "client_id": "c1", "scope": REQUIRED_SCOPE, "jti": "j4", "iat": now, "exp": now + 60}, self.signing_key, algorithm="HS256")),
            ]
            for label, tok in bad_tokens:
                res = await client.post(
                    self.mcp_url,
                    headers={"Authorization": f"Bearer {tok}", "Accept": "application/json, text/event-stream"},
                    json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                )
                self.assertEqual(res.status_code, 401, msg=label)

            # Valid signature & principal but lacking required scope -> 403 insufficient_scope.
            wrong_scope = jwt.encode(
                {"iss": self.base_url, "aud": self.mcp_url, "sub": "chatgpt-operator", "client_id": "c1", "scope": "other:read", "jti": "j5", "iat": now, "exp": now + 60},
                self.signing_key,
                algorithm="HS256",
            )
            res_scope = await client.post(
                self.mcp_url,
                headers={"Authorization": f"Bearer {wrong_scope}", "Accept": "application/json, text/event-stream"},
                json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
            )
            self.assertEqual(res_scope.status_code, 401)  # Rejected at token principal allowed_scopes check

            # Oversized body (> 16 KiB) on /mcp rejected with 413.
            valid_tok = jwt.encode(
                {"iss": self.base_url, "aud": self.mcp_url, "sub": "chatgpt-operator", "client_id": "c1", "scope": REQUIRED_SCOPE, "jti": "j6", "iat": now, "exp": now + 60},
                self.signing_key,
                algorithm="HS256",
            )
            too_big = await client.post(
                self.mcp_url,
                headers={"Authorization": f"Bearer {valid_tok}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"},
                content=b"{" + b" " * (20 * 1024) + b"}",
            )
            self.assertEqual(too_big.status_code, 413)

    async def test_streamable_http_oauth_six_scenarios_and_gateway_reconciliation(self) -> None:
        executed_ids: list[str] = []
        async with oauth_mcp_session(self.mcp_url, _free_port(), "chatgpt-operator", self.chatgpt_secret) as (
            session,
            storage,
            session_id,
        ):
            self.assertTrue(session_id)
            self.assertIsNotNone(storage.tokens)
            self.assertIsNotNone(storage.tokens.refresh_token)

            tools = {t.name: t for t in (await session.list_tools()).tools}
            self.assertEqual(set(tools), {"run_synthetic_scenario", "request_status", "execute_authorized"})
            for name, tool in tools.items():
                self.assertEqual(tool.annotations.read_only_hint, name == "request_status")
                self.assertIs(tool.input_schema["additionalProperties"], False)

            for fixture, expected_score in zip(SCENARIOS, (65, 35, 5, 75, 90, None), strict=True):
                res = await self._invoke(session, "run_synthetic_scenario", scenario=fixture.action)
                req_id = res["requestId"]
                self.assertEqual((res["decision"], res["riskScore"]), (fixture.expected_decision, expected_score))
                if fixture.expected_decision == "HUMAN_APPROVAL":
                    self.assertEqual(res["status"], "PENDING")
                    denied_pending = await self._invoke(session, "execute_authorized", requestId=req_id)
                    self.assertEqual((denied_pending["error"], denied_pending["status"]), ("NOT_ELIGIBLE", "PENDING"))
                    approve = fixture.action == "SEND_BULK_EMAIL"
                    self._decide(req_id, "APPROVE" if approve else "REJECT")
                    status_after = await self._invoke(session, "request_status", requestId=req_id)
                    self.assertEqual(status_after["status"], "APPROVED" if approve else "REJECTED")
                    res = await self._invoke(session, "execute_authorized", requestId=req_id)
                expected_status = {"DELETE_FILE": "REJECTED", "CHANGE_SECURITY_SETTING": "BLOCKED"}.get(
                    fixture.action, "EXECUTED"
                )
                self.assertEqual((res["requestId"], res["status"]), (req_id, expected_status))
                if expected_status == "EXECUTED":
                    self.assertIs(res["simulated"], True)
                    executed_ids.append(req_id)
                replay = await self._invoke(session, "execute_authorized", requestId=req_id)
                self.assertEqual(replay["error"], "NOT_ELIGIBLE")

        self.assertEqual(await self._control("evidence"), {"proposals": 6, "executions": 4, "effects": sorted(executed_ids)})
        self.assertEqual(
            human_request(self.gateway_url, "/dashboard/stats", self.admin_jwt),
            {"totalRequests": 6, "allowed": 3, "blocked": 1, "pending": 0, "executed": 4, "riskDistribution": {"low": 1, "medium": 2, "high": 2}},
        )
        self.assertEqual(human_request(self.gateway_url, "/requests?status=REJECTED", self.admin_jwt)["total"], 1)
        self.assertEqual(human_request(self.gateway_url, "/requests?status=BLOCKED", self.admin_jwt)["total"], 1)
        audit_exec = human_request(self.gateway_url, "/audit?eventType=REQUEST_EXECUTED", self.admin_jwt)["items"]
        self.assertEqual(sorted(item["requestId"] for item in audit_exec), sorted(executed_ids))

    async def test_cross_principal_isolation_session_hijack_revocation_concurrency_and_refresh(self) -> None:
        async with oauth_mcp_session(
            self.mcp_url, _free_port(), "chatgpt-operator", self.chatgpt_secret, terminate_on_close=False
        ) as (
            chatgpt_sess,
            chatgpt_store,
            chatgpt_sid,
        ):
            async with oauth_mcp_session(
                self.mcp_url, _free_port(), "claude-operator", self.claude_secret, terminate_on_close=False
            ) as (
                claude_sess,
                claude_store,
                claude_sid,
            ):
                # 1. Cross-principal session hijack must be rejected (404 per StreamableHTTPSessionManager).
                async with httpx2.AsyncClient(timeout=10.0) as raw:
                    hijack = await raw.post(
                        self.mcp_url,
                        headers={
                            "Authorization": f"Bearer {claude_store.tokens.access_token}",
                            "mcp-session-id": chatgpt_sid,
                            "Accept": "application/json, text/event-stream",
                            "Content-Type": "application/json",
                        },
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                    )
                    self.assertEqual(hijack.status_code, 404)

                # 2. Cross-principal / cross-agent access denial on owner's pending request.
                created = await self._invoke(chatgpt_sess, "run_synthetic_scenario", scenario="SEND_BULK_EMAIL")
                req_id = created["requestId"]
                cross = await self._invoke(claude_sess, "request_status", requestId=req_id)
                self.assertEqual(cross, {"error": "GATEWAY_DENIED", "httpStatus": 403})

                # 3. Concurrent execution race allows only 1 winning execution.
                self._decide(req_id, "APPROVE")
                race = await asyncio.gather(*(self._invoke(chatgpt_sess, "execute_authorized", requestId=req_id) for _ in range(2)))
                self.assertEqual(sum("executionId" in r for r in race), 1)
                self.assertEqual((await self._control("evidence"))["effects"], [req_id])

                # 4. Refresh token rotation invalidates prior refresh token, and revocation blocks access token immediately.
                async with httpx2.AsyncClient(timeout=10.0) as raw:
                    old_refresh = chatgpt_store.tokens.refresh_token
                    rot = await raw.post(
                        f"{self.base_url}/token",
                        data={
                            "grant_type": "refresh_token",
                            "refresh_token": old_refresh,
                            "client_id": chatgpt_store.client_info.client_id,
                            "client_secret": chatgpt_store.client_info.client_secret,
                        },
                    )
                    self.assertEqual(rot.status_code, 200)
                    new_tok = rot.json()
                    self.assertNotEqual(new_tok["refresh_token"], old_refresh)

                    # Reuse old refresh token fails closed cleanly.
                    reuse = await raw.post(
                        f"{self.base_url}/token",
                        data={
                            "grant_type": "refresh_token",
                            "refresh_token": old_refresh,
                            "client_id": chatgpt_store.client_info.client_id,
                            "client_secret": chatgpt_store.client_info.client_secret,
                        },
                    )
                    self.assertEqual(reuse.status_code, 400)

                    # Revoke / disable claude-operator -> immediate 401 rejection on existing access token.
                    self.provider.disable_principal("claude-operator")
                    disabled_call = await raw.post(
                        self.mcp_url,
                        headers={
                            "Authorization": f"Bearer {claude_store.tokens.access_token}",
                            "mcp-session-id": claude_sid,
                            "Accept": "application/json, text/event-stream",
                            "Content-Type": "application/json",
                        },
                        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
                    )
                    self.assertEqual(disabled_call.status_code, 401)

                    # RFC 7009 explicit token revocation invalidates chatgpt access & rotated refresh token.
                    revoke = await raw.post(
                        f"{self.base_url}/revoke",
                        data={
                            "token": new_tok["access_token"],
                            "client_id": chatgpt_store.client_info.client_id,
                            "client_secret": chatgpt_store.client_info.client_secret,
                        },
                    )
                    self.assertEqual(revoke.status_code, 200)
                    after_revoke = await raw.post(
                        self.mcp_url,
                        headers={
                            "Authorization": f"Bearer {new_tok['access_token']}",
                            "mcp-session-id": chatgpt_sid,
                            "Accept": "application/json, text/event-stream",
                            "Content-Type": "application/json",
                        },
                        json={"jsonrpc": "2.0", "id": 3, "method": "tools/list"},
                    )
                    self.assertEqual(after_revoke.status_code, 401)

    async def test_per_principal_rate_limit_and_https_public_origin_metadata(self) -> None:
        # Verify explicit HTTPS public origin enforcement & per-principal rate limit (CALL_LIMIT).
        https_port = _free_port()
        settings = RemoteMcpSettings(
                host="127.0.0.1",
                port=https_port,
                gateway_base_url="http://127.0.0.1:8871/api",
                public_origin="https://mcp-demo.example",
                principals=[
                    RemotePrincipal.from_plaintext_secret(
                        principal_id="chatgpt-operator",
                        provider_label="ChatGPT Plus",
                        secret=self.chatgpt_secret,
                        api_key=self.owner_key,
                        enabled=True,
                    )
                ],
                signing_key=self.signing_key,
                per_principal_rpm=1,
        )
        with patch("mcp_remote._verify_disposable_gateway"):
            https_app, _ = create_remote_mcp_app(settings)
        with _RunningRemoteServer(https_app, "127.0.0.1", https_port):
            async with httpx2.AsyncClient(timeout=10.0) as client:
                prm = await client.get(
                    f"http://127.0.0.1:{https_port}/.well-known/oauth-protected-resource/mcp",
                    headers={"Host": "mcp-demo.example"},
                )
                self.assertEqual(prm.status_code, 200)
                self.assertEqual(prm.json()["resource"], "https://mcp-demo.example/mcp")
                self.assertEqual(prm.json()["authorization_servers"], ["https://mcp-demo.example"])

                bad = await client.get(
                    f"http://127.0.0.1:{https_port}/.well-known/oauth-protected-resource/mcp",
                    headers={"Host": "untrusted.example"},
                )
                self.assertEqual(bad.status_code, 421)

            rl_port = _free_port()
            rl_app, _ = create_remote_mcp_app(
                RemoteMcpSettings(
                    host="127.0.0.1",
                    port=rl_port,
                    gateway_base_url=self.gateway_url,
                    public_origin=None,
                    principals=[
                        RemotePrincipal.from_plaintext_secret(
                            principal_id="chatgpt-operator",
                            provider_label="ChatGPT Plus",
                            secret=self.chatgpt_secret,
                            api_key=self.owner_key,
                            enabled=True,
                        )
                    ],
                    signing_key=self.signing_key,
                    allow_loopback_redirects=True,
                    per_principal_rpm=1,
                )
            )
            with _RunningRemoteServer(rl_app, "127.0.0.1", rl_port):
                async with oauth_mcp_session(
                    f"http://127.0.0.1:{rl_port}/mcp", _free_port(), "chatgpt-operator", self.chatgpt_secret
                ) as (sess, _, _):
                    first = await self._invoke(sess, "run_synthetic_scenario", scenario="DRAFT_EMAIL")
                    self.assertEqual(first["status"], "EXECUTED")
                    second = await self._invoke(sess, "request_status", requestId=first["requestId"])
                    self.assertEqual(second, {"error": "CALL_LIMIT"})

    async def test_stateless_json_mode_offline_scope_and_separate_claude_gateway(self) -> None:
        # 1. Launch a second completely isolated disposable gateway DB for Claude.
        claude_key = secrets.token_urlsafe(32)
        claude_gw = await asyncio.create_subprocess_exec(
            "node",
            str(HERE / "mcp_demo_gateway.mjs"),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            seed = {"digest": sha256(claude_key.encode()).hexdigest(), "observer": sha256(self.observer_key.encode()).hexdigest(), "env": self.env}
            claude_gw.stdin.write((json.dumps(seed) + "\n").encode())
            await claude_gw.stdin.drain()
            claude_info = json.loads(await asyncio.wait_for(claude_gw.stdout.readline(), 15))
            claude_gw_url = claude_info["url"]

            qt_port = _free_port()
            qt_app, _ = create_remote_mcp_app(
                RemoteMcpSettings(
                    host="127.0.0.1",
                    port=qt_port,
                    gateway_base_url=self.gateway_url,
                    public_origin=None,
                    principals=[
                        RemotePrincipal.from_plaintext_secret(
                            principal_id="chatgpt-operator",
                            provider_label="ChatGPT Plus",
                            secret=self.chatgpt_secret,
                            api_key=self.owner_key,
                            gateway_base_url=self.gateway_url,
                            enabled=True,
                        ),
                        RemotePrincipal.from_plaintext_secret(
                            principal_id="claude-operator",
                            provider_label="Claude Free",
                            secret=self.claude_secret,
                            api_key=claude_key,
                            gateway_base_url=claude_gw_url,
                            enabled=True,
                        ),
                    ],
                    signing_key=self.signing_key,
                    allow_loopback_redirects=True,
                    json_response=True,
                    stateless_http=True,
                )
            )
            qt_mcp_url = f"http://127.0.0.1:{qt_port}/mcp"
            with _RunningRemoteServer(qt_app, "127.0.0.1", qt_port):
                # offline_access + agentshield:tools succeeds; plain JSON response (no SSE) returns application/json.
                flow = _HeadlessOAuthFlow("claude-operator", self.claude_secret)
                storage = _MemoryTokenStorage()
                auth = OAuthClientProvider(
                    server_url=qt_mcp_url,
                    client_metadata=OAuthClientMetadata(
                        client_name="Claude QuickTunnel Test",
                        redirect_uris=[f"http://127.0.0.1:{_free_port()}/callback"],
                        grant_types=["authorization_code", "refresh_token"],
                        response_types=["code"],
                        scope=f"{REQUIRED_SCOPE} offline_access",
                    ),
                    storage=storage,
                    redirect_handler=flow.redirect_handler,
                    callback_handler=flow.callback_handler,
                )
                async with httpx2.AsyncClient(auth=auth, timeout=20.0) as raw:
                    init = await raw.post(
                        qt_mcp_url,
                        headers={"Accept": "application/json, text/event-stream", "Content-Type": "application/json"},
                        json={
                            "jsonrpc": "2.0",
                            "id": 1,
                            "method": "initialize",
                            "params": {
                                "protocolVersion": "2025-03-26",
                                "capabilities": {},
                                "clientInfo": {"name": "claude-qt", "version": "1.0"},
                            },
                        },
                    )
                    self.assertEqual(init.status_code, 200)
                    self.assertTrue(init.headers.get("content-type", "").startswith("application/json"))

                    call = await raw.post(
                        qt_mcp_url,
                        headers={"Accept": "application/json, text/event-stream", "Content-Type": "application/json"},
                        json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "run_synthetic_scenario", "arguments": {"scenario": "DRAFT_EMAIL"}}},
                    )
                    self.assertEqual(call.status_code, 200)
                    self.assertTrue(call.headers.get("content-type", "").startswith("application/json"))
                    self.assertEqual(call.json()["result"]["structuredContent"]["status"], "EXECUTED")

                # Verify isolated Claude gateway recorded the proposal while ChatGPT gateway stayed clean (0 proposals).
                claude_gw.stdin.write(b"evidence\n")
                await claude_gw.stdin.drain()
                claude_ev = json.loads(await asyncio.wait_for(claude_gw.stdout.readline(), 15))
                self.assertEqual((claude_ev["proposals"], claude_ev["executions"]), (1, 1))
                self.assertEqual((await self._control("evidence"))["proposals"], 0)
        finally:
            claude_gw.stdin.close()
            await asyncio.wait_for(claude_gw.wait(), 10)

    def test_distinct_principal_key_sharing_is_rejected_and_env_loader_is_strict(self) -> None:
        shared_key = secrets.token_urlsafe(32)
        with self.assertRaises(ValueError):
            create_remote_mcp_app(
                RemoteMcpSettings(
                    host="127.0.0.1",
                    port=8765,
                    gateway_base_url=self.gateway_url,
                    public_origin=None,
                    principals=[
                        RemotePrincipal.from_plaintext_secret(
                            principal_id="chatgpt-operator",
                            provider_label="ChatGPT Plus",
                            secret="chatgpt-secret-1234",
                            api_key=shared_key,
                            enabled=True,
                        ),
                        RemotePrincipal.from_plaintext_secret(
                            principal_id="claude-operator",
                            provider_label="Claude Free",
                            secret="claude-secret-1234",
                            api_key=shared_key,
                            enabled=True,
                        ),
                    ],
                )
            )

        with self.assertRaises(ConfigError):
            load_settings_from_env(
                {
                    "AGENTSHIELD_API_MODE": "live",
                    "AGENTSHIELD_API_BASE_URL": self.gateway_url,
                    "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET": "chatgpt-secret-1234",
                    "AGENTSHIELD_API_KEY": shared_key,
                }
            )


def _find_starlette_app(obj):
    cur = obj
    while not hasattr(cur, "router"):
        cur = getattr(cur, "app")
    return cur


class LocalLiveMcpTests(unittest.IsolatedAsyncioTestCase):
    def _env(self, **overrides):
        return {
            "AGENTSHIELD_API_MODE": "live",
            "AGENTSHIELD_API_BASE_URL": LIVE_GATEWAY_URL,
            "AGENTSHIELD_API_KEY": secrets.token_urlsafe(32),
            "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET": secrets.token_urlsafe(24),
            **overrides,
        }

    def test_public_origin_and_wrong_principal_targets_fail_before_io(self):
        for changes in (
            {"AGENTSHIELD_MCP_PUBLIC_ORIGIN": "https://preview.example"},
            {"AGENTSHIELD_MCP_REMOTE_HOST": "0.0.0.0"},
            {"AGENTSHIELD_MCP_REMOTE_HOST": "localhost"},
            {"AGENTSHIELD_API_BASE_URL": "http://127.0.0.1:8871/api"},
            {"AGENTSHIELD_API_MODE": "mock"},
        ):
            with self.subTest(changes=changes), self.assertRaises(ConfigError):
                load_settings_from_env(self._env(**changes))
        with patch("mcp_remote._verify_disposable_gateway") as proof, patch("mcp_remote.gateway_call") as gateway:
            settings = load_settings_from_env(self._env())
            settings.public_origin = "https://preview.example"
            with self.assertRaises(ConfigError):
                create_remote_mcp_app(settings)
            settings.public_origin = None
            settings.principals[0].gateway_base_url = "http://127.0.0.1:8872/api"
            with self.assertRaises(ConfigError):
                create_remote_mcp_app(settings)
            proof.assert_not_called()
            gateway.assert_not_called()

    async def test_local_oauth_session_routes_only_to_its_live_binding(self):
        port = _free_port()
        env = self._env(AGENTSHIELD_MCP_REMOTE_PORT=str(port), AGENTSHIELD_MCP_STATELESS="true")
        base = f"http://127.0.0.1:{port}"
        app, _ = create_remote_mcp_app(load_settings_from_env(env))
        identifier = str(uuid4())
        record = {"id": identifier, "action": "SEND_BULK_EMAIL", "decision": "HUMAN_APPROVAL",
                  "status": "PENDING", "riskScore": 75, "expiresAt": "2099-01-01T00:00:00Z"}
        calls = []

        async def gateway(operation, argument, deadline, *, config):
            self.assertEqual((config.mode, config.base_url), ("live", LIVE_GATEWAY_URL))
            self.assertEqual(config.api_key, env["AGENTSHIELD_API_KEY"])
            calls.append(operation)
            return record

        with patch("mcp_remote.gateway_call", side_effect=gateway):
            with _RunningRemoteServer(app, "127.0.0.1", port):
                async with httpx2.AsyncClient(timeout=5) as raw:
                    self.assertEqual((await raw.post(base + "/mcp")).status_code, 401)
                    for headers in ({"Origin": "https://chatgpt.com"}, {"CF-Connecting-IP": "192.0.2.1"},
                                    {"X-Forwarded-For": "127.0.0.1"}):
                        self.assertEqual((await raw.post(base + "/mcp", headers=headers)).status_code, 403)
                    self.assertEqual((await raw.post(base + "/mcp",
                                      headers={"Host": "preview.example"})).status_code, 421)
                    denied = await raw.post(base + "/register", json={
                        "client_name": "Hosted callback", "redirect_uris": [
                            "https://chatgpt.com/connector_platform_oauth_redirect"],
                        "grant_types": ["authorization_code"], "response_types": ["code"],
                    })
                    self.assertEqual(denied.status_code, 400)
                    self.assertEqual(denied.json()["error"], "invalid_redirect_uri")
                self.assertEqual(calls, [])
                async with asyncio.timeout(20):
                    async with oauth_mcp_session(
                        base + "/mcp", _free_port(), "chatgpt-operator", env["AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET"]
                    ) as (session, _, _):
                        proposal = await session.call_tool("run_synthetic_scenario", {"scenario": "SEND_BULK_EMAIL"})
                        self.assertEqual(proposal.structured_content["status"], "PENDING")
                        denied = await session.call_tool("execute_authorized", {"requestId": identifier})
                        self.assertEqual(denied.structured_content["error"], "NOT_ELIGIBLE")
        self.assertEqual(calls, ["propose", "status"])


class RemoteMcpHardeningTests(unittest.IsolatedAsyncioTestCase):
    """Focused Phase 48.4C remediation verification against ASGI/Starlette edge & OAuth provider."""

    def setUp(self) -> None:
        self.secret = "Operator-Secret-Phrase-123!"
        self.signing_key = secrets.token_bytes(32)
        self.origin = "https://mcp-demo.example"
        self.base_headers = {"Host": "mcp-demo.example"}
        self.now = 1_800_000_000.0
        self.mono = 1_000.0

    def _clock(self) -> float:
        return self.now

    def _rate_clock(self) -> float:
        return self.mono

    def _public_settings(self):
        principals, proof_keys = [], {}
        for label, port in (("chatgpt", 8871), ("claude", 8872)):
            principal = RemotePrincipal.from_plaintext_secret(
                principal_id=f"{label}-operator", provider_label=label, secret=self.secret,
                api_key=secrets.token_urlsafe(32), gateway_base_url=f"http://127.0.0.1:{port}/api",
            )
            principals.append(principal)
            proof_keys[principal.principal_id] = secrets.token_hex(32)
        return RemoteMcpSettings("127.0.0.1", 8765, "http://127.0.0.1:8871/api", self.origin,
                                 principals, gateway_proof_keys=proof_keys)

    def test_public_mode_rejects_unsafe_targets_before_connecting(self):
        settings = self._public_settings()
        with patch("mcp_remote.HTTPConnection") as connect:
            for target in ("http://127.0.0.1:8081/api", "http://127.0.0.1:8080/api",
                           "http://127.0.0.1:9999/api", "http://127.0.0.1:8872/api",
                           "http://localhost:8871/api", "http://127.0.0.1:8871/api/",
                           "http://127.0.0.1:8871/api?secret=false", "http://127.0.0.1:bad/api"):
                with self.subTest(target=target), self.assertRaises(ConfigError):
                    settings.gateway_base_url = target
                    create_remote_mcp_app(settings)
            settings.gateway_base_url = "http://127.0.0.1:8871/api"
            settings.principals[1].gateway_base_url = settings.gateway_base_url
            with self.assertRaises(ConfigError):
                create_remote_mcp_app(settings)
            connect.assert_not_called()

    def test_public_mode_rejects_missing_or_unavailable_gateway_proof(self):
        settings = self._public_settings()
        key = settings.gateway_proof_keys.pop("chatgpt-operator")
        with patch("mcp_remote.HTTPConnection") as connect, self.assertRaises(ConfigError):
            create_remote_mcp_app(settings)
        connect.assert_not_called()
        settings.gateway_proof_keys["chatgpt-operator"] = key
        with patch("mcp_remote.HTTPConnection") as connect, self.assertRaises(ConfigError):
            connect.return_value.request.side_effect = ConnectionRefusedError
            create_remote_mcp_app(settings)

    @asynccontextmanager
    async def _disposable_launcher(self, port, principal, proof_key, *, invalid=False):
        private = {
            "DEMO_AGENT_API_KEY": principal.api_key, "DEMO_GATEWAY_PROOF_KEY": proof_key,
            "MOCK_JWT_SECRET": secrets.token_hex(32),
            "MOCK_ADMIN_PASSWORD": secrets.token_urlsafe(24), "MOCK_APPROVER_PASSWORD": secrets.token_urlsafe(24),
        }
        env = dict(os.environ, DEMO_GATEWAY_PORT=str(port), **private)
        if invalid:
            del env["MOCK_APPROVER_PASSWORD"]
        process = await asyncio.create_subprocess_exec(
            "node", str(HERE.parent / "remote_demo_gateway.mjs"), env=env,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        first_line = b""
        try:
            if not invalid:
                first_line = await asyncio.wait_for(process.stdout.readline(), 12)
                self.assertTrue(first_line.startswith(b"Disposable "))
            yield
        finally:
            process.stdin.close()
            try:
                out, err = await asyncio.wait_for(process.communicate(), 10)
            except TimeoutError:
                process.kill()
                await asyncio.wait_for(process.wait(), 5)
                raise
            self.assertEqual(process.returncode, int(invalid))
            self.assertFalse(any(value.encode() in first_line + out + err for value in private.values()))

    async def test_real_disposable_launchers_prove_both_identities_without_logging_credentials(self):
        settings = self._public_settings()
        async with AsyncExitStack() as stack:
            for principal, port in zip(settings.principals, (8871, 8872), strict=True):
                await stack.enter_async_context(self._disposable_launcher(
                    port, principal, settings.gateway_proof_keys[principal.principal_id]))
            await asyncio.wait_for(asyncio.to_thread(create_remote_mcp_app, settings), 8)
            for principal in settings.principals:
                with self.subTest(principal=principal.principal_id):
                    original = settings.gateway_proof_keys[principal.principal_id]
                    settings.gateway_proof_keys[principal.principal_id] = secrets.token_hex(32)
                    with self.assertRaises(ConfigError):
                        await asyncio.wait_for(asyncio.to_thread(create_remote_mcp_app, settings), 8)
                    settings.gateway_proof_keys[principal.principal_id] = original
            settings.principals[0].api_key = secrets.token_urlsafe(32)
            with self.assertRaises(ConfigError):
                await asyncio.wait_for(asyncio.to_thread(create_remote_mcp_app, settings), 8)
        async with self._disposable_launcher(8871, settings.principals[0], secrets.token_hex(32), invalid=True):
            pass

    def _make_app(self, **overrides):
        principal = RemotePrincipal.from_plaintext_secret(
            principal_id="chatgpt-operator",
            provider_label="ChatGPT Plus",
            secret=self.secret,
            api_key="ephemeral-test-agent-key",
            enabled=True,
        )
        kwargs = {
            "host": "127.0.0.1",
            "port": 8765,
            "gateway_base_url": "http://127.0.0.1:8871/api",
            "public_origin": self.origin,
            "principals": [principal],
            "signing_key": self.signing_key,
            "oauth_clock": self._clock,
            "rate_clock": self._rate_clock,
        }
        kwargs.update(overrides)
        # These ASGI-only tests target OAuth. The real launcher is tested separately.
        with patch("mcp_remote._verify_disposable_gateway"):
            return create_remote_mcp_app(RemoteMcpSettings(**kwargs))

    @staticmethod
    def _pkce_pair() -> tuple[str, str]:
        import base64

        verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode("ascii")
        challenge = base64.urlsafe_b64encode(sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
        return verifier, challenge

    async def _register(self, client: httpx2.AsyncClient, name: str, auth_method: str = "none") -> httpx2.Response:
        return await client.post(
            "/register",
            headers=self.base_headers,
            json={
                "client_name": name,
                "redirect_uris": ["https://chatgpt.com/connector_platform_oauth_redirect"],
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "token_endpoint_auth_method": auth_method,
                "scope": f"{REQUIRED_SCOPE} offline_access",
            },
        )

    async def _start_consent(self, client: httpx2.AsyncClient, client_id: str, challenge: str, state: str = "st") -> tuple[str, str]:
        auth_res = await client.get(
            "/authorize",
            headers=self.base_headers,
            params={
                "response_type": "code",
                "client_id": client_id,
                "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "scope": f"{REQUIRED_SCOPE} offline_access",
                "state": state,
            },
            follow_redirects=False,
        )
        self.assertEqual(auth_res.status_code, 302)
        self.assertEqual(auth_res.headers.get("cache-control"), "no-store")
        self.assertEqual(auth_res.headers.get("pragma"), "no-cache")
        loc = auth_res.headers["location"]
        self.assertIn("/oauth/consent", loc)
        tx = parse_qs(urlsplit(loc).query)["tx"][0]
        page = await client.get("/oauth/consent", headers=self.base_headers, params={"tx": tx})
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.headers.get("cache-control"), "no-store")
        self.assertEqual(page.headers.get("pragma"), "no-cache")
        csrf = re.search(r'name="csrf_token" value="([^"]+)"', page.text).group(1)
        return tx, csrf

    async def test_registration_exhaustion_recovery_and_active_client_protection(self) -> None:
        app, provider = self._make_app(max_clients=3, oauth_register_rpm=50, oauth_global_rpm=200, oauth_per_ip_rpm=200)
        inner = _find_starlette_app(app)
        verifier, challenge = self._pkce_pair()
        async with inner.router.lifespan_context(inner):
            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=self.origin) as client:
                # 1. Register an active legitimate client and mint a live refresh/access grant.
                legit_reg = await self._register(client, "chatgpt-active", auth_method="client_secret_post")
                self.assertEqual(legit_reg.status_code, 201)
                self.assertEqual(legit_reg.headers.get("cache-control"), "no-store")
                self.assertEqual(legit_reg.headers.get("pragma"), "no-cache")
                legit_info = legit_reg.json()

                tx, csrf = await self._start_consent(client, legit_info["client_id"], challenge, state="legit")
                consent_ok = await client.post(
                    "/oauth/consent",
                    headers=self.base_headers,
                    data={
                        "tx": tx,
                        "csrf_token": csrf,
                        "principal_id": "chatgpt-operator",
                        "passphrase": self.secret,
                        "decision": "approve",
                    },
                    follow_redirects=False,
                )
                self.assertEqual(consent_ok.status_code, 302)
                self.assertEqual(consent_ok.headers.get("cache-control"), "no-store")
                code = parse_qs(urlsplit(consent_ok.headers["location"]).query)["code"][0]
                tok = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "authorization_code",
                        "code": code,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "client_id": legit_info["client_id"],
                        "client_secret": legit_info["client_secret"],
                        "code_verifier": verifier,
                    },
                )
                self.assertEqual(tok.status_code, 200)
                self.assertEqual(tok.headers.get("cache-control"), "no-store")
                self.assertEqual(tok.headers.get("pragma"), "no-cache")

                # 2. Fill remaining DCR slots with grantless attacker clients -> 4th registration evicts spam, NOT legit client.
                spam1 = await self._register(client, "spam-1")
                spam2 = await self._register(client, "spam-2")
                self.assertEqual((spam1.status_code, spam2.status_code), (201, 201))

                recovered = await self._register(client, "claude-recovered")
                self.assertEqual(recovered.status_code, 201)
                self.assertIsNotNone(await provider.get_client(legit_info["client_id"]))
                self.assertIsNone(await provider.get_client(spam1.json()["client_id"]))

                # 3. Active static clients cannot be evicted once all slots belong to active clients.
                static_client = OAuthClientInformationFull(
                    client_id="static-protected",
                    redirect_uris=["https://claude.ai/api/mcp/auth_callback"],
                    grant_types=["authorization_code", "refresh_token"],
                    response_types=["code"],
                    token_endpoint_auth_method="none",
                )
                provider._clients.pop(spam2.json()["client_id"], None)
                provider._clients.pop(recovered.json()["client_id"], None)
                provider.register_static_client(static_client)
                static_two = OAuthClientInformationFull(
                    client_id="static-protected-2",
                    redirect_uris=["https://claude.ai/api/mcp/auth_callback"],
                    grant_types=["authorization_code", "refresh_token"],
                    response_types=["code"],
                    token_endpoint_auth_method="none",
                )
                provider.register_static_client(static_two)
                blocked = await self._register(client, "cannot-evict-active")
                self.assertEqual(blocked.status_code, 400)
                self.assertIsNotNone(await provider.get_client(legit_info["client_id"]))
                self.assertIsNotNone(await provider.get_client("static-protected"))

    async def test_authorize_tx_exhaustion_recovery_and_rate_limit_ignores_proxy_headers(self) -> None:
        app, _ = self._make_app(
            max_pending_tx=2,
            oauth_register_rpm=5,
            oauth_authorize_rpm=20,
            oauth_per_ip_rpm=3,
            oauth_global_rpm=10,
        )
        inner = _find_starlette_app(app)
        _, challenge = self._pkce_pair()
        async with inner.router.lifespan_context(inner):
            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=self.origin) as client:
                reg = await self._register(client, "tx-test")
                self.assertEqual(reg.status_code, 201)
                cid = reg.json()["client_id"]

                # Spoofing X-Forwarded-For / Forwarded / CF-Connecting-IP cannot bypass per-peer 429 rate limits.
                r1 = await client.get(
                    "/.well-known/oauth-authorization-server",
                    headers={**self.base_headers, "X-Forwarded-For": "198.51.100.1", "CF-Connecting-IP": "198.51.100.1"},
                )
                r2 = await client.get(
                    "/.well-known/oauth-authorization-server",
                    headers={**self.base_headers, "X-Forwarded-For": "198.51.100.2", "Forwarded": "for=198.51.100.2"},
                )
                r3 = await client.get(
                    "/.well-known/oauth-authorization-server",
                    headers={**self.base_headers, "X-Forwarded-For": "198.51.100.3", "True-Client-IP": "198.51.100.3"},
                )
                self.assertEqual((r1.status_code, r2.status_code), (200, 200))
                self.assertEqual(r3.status_code, 429)
                self.assertGreaterEqual(int(r3.headers["retry-after"]), 1)

                # Metadata accurately advertises "none" & RFC 9207 `iss`.
                meta = r1.json()
                self.assertEqual(meta["token_endpoint_auth_methods_supported"], ["client_secret_post", "client_secret_basic", "none"])
                self.assertTrue(meta["authorization_response_iss_parameter_supported"])

                # Advance monotonic rate clock past 60s -> rate window recovers cleanly, then test tx cap.
                self.mono += 61.0
                ok_a1 = await client.get(
                    "/authorize",
                    headers=self.base_headers,
                    params={
                        "response_type": "code",
                        "client_id": cid,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "scope": REQUIRED_SCOPE,
                        "state": "a1",
                    },
                    follow_redirects=False,
                )
                ok_a2 = await client.get(
                    "/authorize",
                    headers=self.base_headers,
                    params={
                        "response_type": "code",
                        "client_id": cid,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "scope": REQUIRED_SCOPE,
                        "state": "a2",
                    },
                    follow_redirects=False,
                )
                full_a3 = await client.get(
                    "/authorize",
                    headers=self.base_headers,
                    params={
                        "response_type": "code",
                        "client_id": cid,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "scope": REQUIRED_SCOPE,
                        "state": "a3",
                    },
                    follow_redirects=False,
                )
                self.assertIn("/oauth/consent", ok_a1.headers["location"])
                self.assertIn("/oauth/consent", ok_a2.headers["location"])
                self.assertEqual(parse_qs(urlsplit(full_a3.headers["location"]).query)["error"][0], "temporarily_unavailable")

                # Advancing OAuth TTL expires stale tx slots and restores /authorize availability.
                self.mono += 61.0
                self.now += 301.0
                recovered_a4 = await client.get(
                    "/authorize",
                    headers=self.base_headers,
                    params={
                        "response_type": "code",
                        "client_id": cid,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "scope": REQUIRED_SCOPE,
                        "state": "a4",
                    },
                    follow_redirects=False,
                )
                self.assertIn("/oauth/consent", recovered_a4.headers["location"])

    async def test_cross_tx_bruteforce_lockout_bounded_scrypt_and_responsive_event_loop(self) -> None:
        import mcp_oauth

        app, _ = self._make_app(
            max_auth_failures=3,
            auth_lockout_seconds=45,
            max_scrypt_concurrency=1,
            max_scrypt_queue=1,
            oauth_global_rpm=100,
            oauth_per_ip_rpm=100,
            oauth_authorize_rpm=100,
        )
        inner = _find_starlette_app(app)
        _, challenge = self._pkce_pair()
        async with inner.router.lifespan_context(inner):
            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=self.origin) as client:
                reg = await self._register(client, "bruteforce-test")
                cid = reg.json()["client_id"]

                # 1. Cross-transaction failure tracking: 3 wrong guesses across 3 distinct tx IDs trigger 429 lockout.
                statuses = []
                for idx in range(3):
                    tx, csrf = await self._start_consent(client, cid, challenge, state=f"bf{idx}")
                    res = await client.post(
                        "/oauth/consent",
                        headers=self.base_headers,
                        data={
                            "tx": tx,
                            "csrf_token": csrf,
                            "principal_id": "chatgpt-operator",
                            "passphrase": f"wrong-passphrase-{idx}",
                            "decision": "approve",
                        },
                        follow_redirects=False,
                    )
                    statuses.append(res.status_code)
                    self.assertEqual(res.headers.get("cache-control"), "no-store")
                    self.assertEqual(res.headers.get("pragma"), "no-cache")
                self.assertEqual(statuses, [401, 401, 429])

                # Even with a brand-new tx and the RIGHT passphrase, cooldown rejects with 429 + Retry-After.
                tx_locked, csrf_locked = await self._start_consent(client, cid, challenge, state="locked")
                locked_res = await client.post(
                    "/oauth/consent",
                    headers=self.base_headers,
                    data={
                        "tx": tx_locked,
                        "csrf_token": csrf_locked,
                        "principal_id": "chatgpt-operator",
                        "passphrase": self.secret,
                        "decision": "approve",
                    },
                    follow_redirects=False,
                )
                self.assertEqual(locked_res.status_code, 429)
                self.assertGreaterEqual(int(locked_res.headers["retry-after"]), 1)

                # Advancing clock past cooldown restores authentication.
                self.now += 46.0
                ok_res = await client.post(
                    "/oauth/consent",
                    headers=self.base_headers,
                    data={
                        "tx": tx_locked,
                        "csrf_token": csrf_locked,
                        "principal_id": "chatgpt-operator",
                        "passphrase": self.secret,
                        "decision": "approve",
                    },
                    follow_redirects=False,
                )
                self.assertEqual(ok_res.status_code, 302)
                self.assertIn("code=", ok_res.headers["location"])

                # 2. Bounded scrypt concurrency + non-blocking event loop during slow verification workers.
                tx_pool = [await self._start_consent(client, cid, challenge, state=f"pool{i}") for i in range(4)]
                active_workers = 0
                peak_workers = 0
                worker_lock = threading.Lock()
                started = asyncio.Event()
                loop = asyncio.get_running_loop()

                def _slow_verify(secret: str, salt: bytes, expected: bytes) -> bool:
                    nonlocal active_workers, peak_workers
                    with worker_lock:
                        active_workers += 1
                        peak_workers = max(peak_workers, active_workers)
                    loop.call_soon_threadsafe(started.set)
                    time.sleep(0.25)
                    with worker_lock:
                        active_workers -= 1
                    return True

                with patch.object(mcp_oauth, "verify_operator_secret", side_effect=_slow_verify):
                    tasks = [
                        asyncio.create_task(
                            client.post(
                                "/oauth/consent",
                                headers=self.base_headers,
                                data={
                                    "tx": tx_i,
                                    "csrf_token": csrf_i,
                                    "principal_id": "chatgpt-operator",
                                    "passphrase": self.secret,
                                    "decision": "approve",
                                },
                                follow_redirects=False,
                            )
                        )
                        for tx_i, csrf_i in tx_pool
                    ]
                    await asyncio.wait_for(started.wait(), timeout=2.0)
                    # While worker threads are blocked in scrypt, the ASGI event loop serves discovery immediately.
                    t0 = time.monotonic()
                    meta = await client.get("/.well-known/oauth-authorization-server", headers=self.base_headers)
                    loop_latency = time.monotonic() - t0
                    self.assertEqual(meta.status_code, 200)
                    self.assertLess(loop_latency, 0.2)
                    results = await asyncio.wait_for(asyncio.gather(*tasks), timeout=5.0)

                self.assertEqual(peak_workers, 1)
                result_codes = sorted(r.status_code for r in results)
                self.assertEqual(result_codes, [302, 302, 429, 429])

    async def test_consent_rechecks_expiration_denial_and_consumption_after_verification(self) -> None:
        app, provider = self._make_app()
        _, challenge = self._pkce_pair()
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=self.origin) as client:
            cid = (await self._register(client, "consent-race")).json()["client_id"]
            for scenario in ("expired", "denied", "concurrent"):
                with self.subTest(scenario=scenario):
                    tx, csrf = await self._start_consent(client, cid, challenge)
                    previous = len(provider._auth_codes)
                    started, release = asyncio.Event(), asyncio.Event()
                    expected_workers = 2 if scenario == "concurrent" else 1
                    count = 0

                    async def pause_verify(*args, **kwargs):
                        nonlocal count
                        count += 1
                        if count == expected_workers:
                            started.set()
                        await release.wait()
                        return True

                    async def submit(decision):
                        return await client.post("/oauth/consent", headers=self.base_headers, data={
                            "tx": tx, "csrf_token": csrf, "decision": decision,
                            "principal_id": "chatgpt-operator", "passphrase": self.secret,
                        }, follow_redirects=False)

                    async with asyncio.timeout(5):
                        with patch("mcp_oauth.anyio.to_thread.run_sync", side_effect=pause_verify):
                            async with asyncio.TaskGroup() as group:
                                approvals = [group.create_task(submit("approve")) for _ in range(expected_workers)]
                                await started.wait()
                                if scenario == "expired":
                                    self.now += 301
                                elif scenario == "denied":
                                    denial = await submit("deny")
                                    self.assertEqual(denial.status_code, 302)
                                    self.assertNotIn("code", parse_qs(urlsplit(denial.headers["location"]).query))
                                release.set()
                    expected = [302, 400] if scenario == "concurrent" else [400]
                    self.assertEqual(sorted(t.result().status_code for t in approvals), expected)
                    self.assertEqual(len(provider._auth_codes) - previous, int(scenario == "concurrent"))

    async def test_refresh_scope_rejection_preserves_token_and_replay_revokes_family(self) -> None:
        app, _ = self._make_app(oauth_global_rpm=100, oauth_per_ip_rpm=100)
        inner = _find_starlette_app(app)
        verifier, challenge = self._pkce_pair()
        async with inner.router.lifespan_context(inner):
            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=self.origin) as client:
                reg = await self._register(client, "refresh-test", auth_method="client_secret_post")
                info = reg.json()
                tx, csrf = await self._start_consent(client, info["client_id"], challenge, state="rf")
                consent = await client.post(
                    "/oauth/consent",
                    headers=self.base_headers,
                    data={
                        "tx": tx,
                        "csrf_token": csrf,
                        "principal_id": "chatgpt-operator",
                        "passphrase": self.secret,
                        "decision": "approve",
                    },
                    follow_redirects=False,
                )
                code = parse_qs(urlsplit(consent.headers["location"]).query)["code"][0]
                tok = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "authorization_code",
                        "code": code,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                        "code_verifier": verifier,
                    },
                )
                self.assertEqual(tok.status_code, 200)
                refresh_1 = tok.json()["refresh_token"]

                # Narrowing refresh to offline_access without agentshield:tools must fail WITHOUT consuming refresh_1.
                bad_refresh = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_1,
                        "scope": "offline_access",
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                    },
                )
                self.assertEqual(bad_refresh.status_code, 400)
                self.assertEqual(bad_refresh.json()["error"], "invalid_scope")
                self.assertEqual(bad_refresh.headers.get("cache-control"), "no-store")
                self.assertEqual(bad_refresh.headers.get("pragma"), "no-cache")

                # Original refresh_1 still succeeds when valid scope is requested.
                rot = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_1,
                        "scope": f"{REQUIRED_SCOPE} offline_access",
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                    },
                )
                self.assertEqual(rot.status_code, 200)
                access_2 = rot.json()["access_token"]
                refresh_2 = rot.json()["refresh_token"]

                # Replaying consumed refresh_1 revokes the entire token family immediately (access_2 & refresh_2 die).
                replay = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_1,
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                    },
                )
                self.assertEqual(replay.status_code, 400)

                dead_access = await client.post(
                    "/mcp",
                    headers={
                        **self.base_headers,
                        "Authorization": f"Bearer {access_2}",
                        "Accept": "application/json, text/event-stream",
                        "Content-Type": "application/json",
                    },
                    json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                )
                self.assertEqual(dead_access.status_code, 401)
                self.assertEqual(dead_access.headers.get("cache-control"), "no-store")
                self.assertEqual(dead_access.headers.get("pragma"), "no-cache")

                dead_refresh_2 = await client.post(
                    "/token",
                    headers=self.base_headers,
                    data={
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_2,
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                    },
                )
                self.assertEqual(dead_refresh_2.status_code, 400)

                # Explicit /revoke always returns no-store / no-cache headers too.
                rev = await client.post(
                    "/revoke",
                    headers=self.base_headers,
                    data={
                        "token": refresh_2,
                        "client_id": info["client_id"],
                        "client_secret": info["client_secret"],
                    },
                )
                self.assertEqual(rev.status_code, 200)
                self.assertEqual(rev.headers.get("cache-control"), "no-store")
                self.assertEqual(rev.headers.get("pragma"), "no-cache")

    def test_public_origin_rejects_userinfo_and_defaults_to_stateless_json(self) -> None:
        bad_origins = [
            "https://user:pass@mcp-demo.example",
            "https://user@mcp-demo.example",
            "http://mcp-demo.example",
            "https://mcp-demo.example/subpath",
            "https://mcp-demo.example?q=1",
            "https://mcp-demo.example#frag",
            "https://mcp-demo.example:badport",
            "https://mcp-demo.example:",
            "https://mcp-demo.example\\evil",
        ]
        for raw in bad_origins:
            with self.assertRaises(ConfigError, msg=raw):
                create_remote_mcp_app(
                    RemoteMcpSettings(
                        host="127.0.0.1",
                        port=8765,
                        gateway_base_url="http://127.0.0.1:8871/api",
                        public_origin=raw,
                        principals=[
                            RemotePrincipal.from_plaintext_secret(
                                principal_id="chatgpt-operator",
                                provider_label="ChatGPT Plus",
                                secret=self.secret,
                                api_key="key-1",
                                enabled=True,
                            )
                        ],
                        signing_key=self.signing_key,
                    )
                )

        public_settings = load_settings_from_env(
            {
                "AGENTSHIELD_API_MODE": "mock",
                "AGENTSHIELD_API_BASE_URL": "http://127.0.0.1:8871/api",
                "AGENTSHIELD_MCP_PUBLIC_ORIGIN": "https://Demo-Tunnel.TryCloudflare.com",
                "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET": self.secret,
                "AGENTSHIELD_API_KEY": "key-1",
            }
        )
        self.assertIs(public_settings.stateless_http, True)
        self.assertIs(public_settings.json_response, True)

        local_settings = load_settings_from_env(
            {
                "AGENTSHIELD_API_MODE": "mock",
                "AGENTSHIELD_API_BASE_URL": "http://127.0.0.1:8871/api",
                "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET": self.secret,
                "AGENTSHIELD_API_KEY": "key-1",
            }
        )
        self.assertIs(local_settings.stateless_http, False)

    async def test_consent_referrer_policy_preserves_same_origin_and_rejects_null_origin(self) -> None:
        settings = self._public_settings()
        with patch("mcp_remote._verify_disposable_gateway", return_value=None):
            app, _ = create_remote_mcp_app(settings)
        inner = _find_starlette_app(app)
        async with inner.router.lifespan_context(inner):
            async with httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=app),
                base_url=self.origin,
                follow_redirects=False,
            ) as client:
                reg = await client.post(
                    "/register",
                    json={
                        "client_name": "ChatGPT",
                        "redirect_uris": ["https://chatgpt.com/connector_platform_oauth_redirect"],
                        "token_endpoint_auth_method": "none",
                        "grant_types": ["authorization_code", "refresh_token"],
                        "response_types": ["code"],
                    },
                )
                self.assertEqual(reg.status_code, 201)
                cid = reg.json()["client_id"]
                from base64 import urlsafe_b64encode
                challenge = urlsafe_b64encode(sha256(b"verifier-1234567890123456789012345678901234").digest()).rstrip(b"=").decode()
                auth = await client.get(
                    "/authorize",
                    params={
                        "response_type": "code",
                        "client_id": cid,
                        "redirect_uri": "https://chatgpt.com/connector_platform_oauth_redirect",
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "scope": REQUIRED_SCOPE,
                        "state": "st-1",
                        "resource": f"{self.origin}/mcp",
                    },
                )
                self.assertEqual(auth.status_code, 302)
                consent_get = await client.get(auth.headers["location"])
                self.assertEqual(consent_get.status_code, 200)
                self.assertEqual(consent_get.headers.get("referrer-policy"), "same-origin")

                tx = re.search(r'name="tx"\s+value="([^"]+)"', consent_get.text).group(1)
                csrf = re.search(r'name="csrf_token"\s+value="([^"]+)"', consent_get.text).group(1)

                null_origin = await client.post(
                    "/oauth/consent",
                    data={"tx": tx, "csrf_token": csrf, "principal_id": "chatgpt-operator",
                          "passphrase": self.secret, "decision": "approve"},
                    headers={"Origin": "null"},
                )
                self.assertEqual(null_origin.status_code, 403)

                bad_pass = await client.post(
                    "/oauth/consent",
                    data={"tx": tx, "csrf_token": csrf, "principal_id": "chatgpt-operator",
                          "passphrase": "wrong-passphrase", "decision": "approve"},
                    headers={"Origin": self.origin},
                )
                self.assertEqual(bad_pass.status_code, 401)
                self.assertEqual(bad_pass.headers.get("referrer-policy"), "same-origin")
                tx = re.search(r'name="tx"\s+value="([^"]+)"', bad_pass.text).group(1)
                csrf = re.search(r'name="csrf_token"\s+value="([^"]+)"', bad_pass.text).group(1)

                same_origin = await client.post(
                    "/oauth/consent",
                    data={"tx": tx, "csrf_token": csrf, "principal_id": "chatgpt-operator",
                          "passphrase": self.secret, "decision": "approve"},
                    headers={"Origin": self.origin},
                )
                self.assertEqual(same_origin.status_code, 302)
                self.assertEqual(same_origin.headers.get("referrer-policy"), "no-referrer")


class PublicLiveAndQuotaTests(unittest.IsolatedAsyncioTestCase):
    """Focused Phase 48.10 tests for opt-in public-live routing, scoping, and session quotas."""

    def _public_live_env(self, **overrides):
        return {
            "AGENTSHIELD_API_MODE": "live",
            "AGENTSHIELD_API_BASE_URL": LIVE_GATEWAY_URL,
            "AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE": "true",
            "AGENTSHIELD_MCP_PUBLIC_ORIGIN": "https://unified-demo.trycloudflare.com",
            "AGENTSHIELD_API_KEY": secrets.token_urlsafe(32),
            "AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET": secrets.token_urlsafe(24),
            "AGENTSHIELD_MCP_CLAUDE_ENABLED": "true",
            "AGENTSHIELD_MCP_CLAUDE_API_KEY": secrets.token_urlsafe(32),
            "AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET": secrets.token_urlsafe(24),
            **overrides,
        }

    def test_public_live_opt_in_is_fail_closed_and_pins_loopback_8080(self) -> None:
        base_env = self._public_live_env()
        for bad_overrides in (
            {"AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE": "false"},
            {"AGENTSHIELD_API_MODE": "mock"},
            {"AGENTSHIELD_API_BASE_URL": "http://127.0.0.1:8871/api"},
            {"AGENTSHIELD_API_BASE_URL": "http://localhost:8080/api"},
            {"AGENTSHIELD_MCP_CLAUDE_API_BASE_URL": "http://127.0.0.1:8872/api"},
            {"AGENTSHIELD_MCP_REMOTE_HOST": "0.0.0.0"},
            {"AGENTSHIELD_MCP_STATELESS": "false"},
            {"AGENTSHIELD_MCP_SESSION_MAX_REQUESTS": "0"},
            {"AGENTSHIELD_MCP_SESSION_MAX_REQUESTS": "201"},
            {"AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS": "19"},
            {"AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS": "9"},
            {"AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS": "invalid"},
            {"AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS": "18", "AGENTSHIELD_MCP_PUBLIC_ORIGIN": "",
             "AGENTSHIELD_MCP_ALLOW_PUBLIC_LIVE": "false"},
            {"AGENTSHIELD_MCP_SESSION_MAX_REQUESTS": "invalid"},
            {"AGENTSHIELD_API_KEY": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl"},
        ):
            with self.subTest(bad_overrides=bad_overrides), self.assertRaises(ConfigError):
                settings = load_settings_from_env({**base_env, **bad_overrides})
                create_remote_mcp_app(settings)

    def test_session_quota_fails_closed_at_max_entries_until_expiry(self) -> None:
        from mcp_remote import _SessionRequestQuota

        now = [1000.0]
        quota = _SessionRequestQuota(max_requests=2, ttl_seconds=60, max_entries=2, clock=lambda: now[0])
        self.assertTrue(quota.admit("s1"))
        self.assertTrue(quota.admit("s2"))
        self.assertFalse(quota.admit("s3"))  # Saturated before TTL expiry: fail closed rather than resetting active quota.
        self.assertTrue(quota.admit("s1"))
        self.assertFalse(quota.admit("s1"))  # Per-session max reached.
        now[0] += 61.0
        self.assertTrue(quota.admit("s3"))

    async def test_public_live_routes_separate_principals_strips_proxy_headers_and_enforces_quota(self) -> None:
        port = _free_port()
        default_env = self._public_live_env(AGENTSHIELD_MCP_REMOTE_PORT=str(port))
        default_app, _ = create_remote_mcp_app(load_settings_from_env(default_env))
        base = f"http://127.0.0.1:{port}"

        with _RunningRemoteServer(default_app, "127.0.0.1", port):
            async with httpx2.AsyncClient(timeout=5) as raw:
                self.assertEqual((await raw.post(base + "/mcp")).status_code, 401)
                self.assertEqual((await raw.post(base + "/mcp", headers={"Host": "evil.example"})).status_code, 421)
                self.assertEqual(
                    (await raw.post(base + "/mcp", headers={"Origin": "https://evil.example"})).status_code, 403
                )
                for origin in ("https://chatgpt.com", "https://claude.ai"):
                    resp = await raw.post(
                        base + "/mcp",
                        headers={"Origin": origin, "CF-Connecting-IP": "198.51.100.10", "X-Forwarded-For": "198.51.100.10"},
                    )
                    self.assertEqual(resp.status_code, 401)
                for hosted_cb in (
                    "https://chatgpt.com/connector_platform_oauth_redirect",
                    "https://claude.ai/api/mcp/auth_callback",
                ):
                    reg = await raw.post(
                        base + "/register",
                        json={
                            "client_name": "Hosted client",
                            "redirect_uris": [hosted_cb],
                            "token_endpoint_auth_method": "none",
                            "grant_types": ["authorization_code", "refresh_token"],
                            "response_types": ["code"],
                        },
                    )
                    self.assertEqual(reg.status_code, 201)
                denied_loopback = await raw.post(
                    base + "/register",
                    json={
                        "client_name": "Loopback blocked by default in public live",
                        "redirect_uris": ["http://127.0.0.1:9999/callback"],
                        "grant_types": ["authorization_code"],
                        "response_types": ["code"],
                    },
                )
                self.assertEqual(denied_loopback.status_code, 400)
                self.assertEqual(denied_loopback.json()["error"], "invalid_redirect_uri")

        port2 = _free_port()
        public_origin = "https://unified-demo.trycloudflare.com"
        env = self._public_live_env(
            AGENTSHIELD_MCP_REMOTE_PORT=str(port2),
            AGENTSHIELD_MCP_PUBLIC_ORIGIN=public_origin,
            AGENTSHIELD_MCP_SESSION_MAX_REQUESTS="2",
            AGENTSHIELD_MCP_REQUEST_STATUS_TIMEOUT_SECONDS="18",
        )
        app, _ = create_remote_mcp_app(load_settings_from_env(env))
        observed_calls: list[tuple[str, str, str, str]] = []
        identifier = str(uuid4())

        async def gateway(operation, argument, deadline, *, config):
            return observe_gateway(operation, deadline, config, 10)

        async def async_status(argument, deadline, *, config):
            self.assertEqual(argument, identifier)
            return observe_gateway("async status", deadline, config, 18)

        def observe_gateway(operation, deadline, config, budget):
            observed_calls.append((operation, config.mode, config.base_url, config.api_key))
            self.assertEqual(config.http_timeout, budget)
            self.assertAlmostEqual(deadline - asyncio.get_running_loop().time(), budget, delta=0.5)
            return {
                "id": identifier,
                "action": "SEND_BULK_EMAIL",
                "decision": "HUMAN_APPROVAL",
                "status": "PENDING",
                "riskScore": 75,
                "expiresAt": "2099-01-01T00:00:00Z",
            }

        async def _mint_token(
            client: httpx2.AsyncClient,
            *,
            redirect_uri: str,
            principal_id: str,
            secret: str,
            client_origin: str,
        ) -> str:
            from base64 import urlsafe_b64encode

            reg = await client.post(
                "/register",
                json={
                    "client_name": principal_id,
                    "redirect_uris": [redirect_uri],
                    "token_endpoint_auth_method": "none",
                    "grant_types": ["authorization_code", "refresh_token"],
                    "response_types": ["code"],
                },
            )
            self.assertEqual(reg.status_code, 201)
            cid = reg.json()["client_id"]
            verifier = f"pkce-verifier-{principal_id}-012345678901234567890123456789"
            challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).rstrip(b"=").decode()
            auth = await client.get(
                "/authorize",
                params={
                    "response_type": "code",
                    "client_id": cid,
                    "redirect_uri": redirect_uri,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "scope": REQUIRED_SCOPE,
                    "state": f"st-{principal_id}",
                    "resource": f"{public_origin}/mcp",
                },
            )
            self.assertEqual(auth.status_code, 302)
            consent_get = await client.get(auth.headers["location"])
            tx = re.search(r'name="tx"\s+value="([^"]+)"', consent_get.text).group(1)
            csrf = re.search(r'name="csrf_token"\s+value="([^"]+)"', consent_get.text).group(1)
            consent_post = await client.post(
                "/oauth/consent",
                data={
                    "tx": tx,
                    "csrf_token": csrf,
                    "principal_id": principal_id,
                    "passphrase": secret,
                    "decision": "approve",
                },
                headers={"Origin": public_origin, "CF-Connecting-IP": "198.51.100.10", "X-Forwarded-For": "198.51.100.10"},
            )
            self.assertEqual(consent_post.status_code, 302)
            code = parse_qs(urlsplit(consent_post.headers["location"]).query)["code"][0]
            tok = await client.post(
                "/token",
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "client_id": cid,
                    "code_verifier": verifier,
                    "resource": f"{public_origin}/mcp",
                },
                headers={"Origin": client_origin, "CF-Connecting-IP": "198.51.100.10"},
            )
            self.assertEqual(tok.status_code, 200)
            return tok.json()["access_token"]

        inner = _find_starlette_app(app)
        with (patch("mcp_remote.gateway_call", side_effect=gateway),
              patch("mcp_remote._read_live_status", side_effect=async_status)):
            async with inner.router.lifespan_context(inner):
                async with httpx2.AsyncClient(
                    transport=httpx2.ASGITransport(app=app),
                    base_url=public_origin,
                    follow_redirects=False,
                ) as client:
                    chatgpt_tok = await _mint_token(
                        client,
                        redirect_uri="https://chatgpt.com/connector_platform_oauth_redirect",
                        principal_id="chatgpt-operator",
                        secret=env["AGENTSHIELD_MCP_CHATGPT_OAUTH_SECRET"],
                        client_origin="https://chatgpt.com",
                    )
                    chatgpt_headers = {
                        "Authorization": f"Bearer {chatgpt_tok}",
                        "Accept": "application/json, text/event-stream",
                        "Content-Type": "application/json",
                        "Origin": "https://chatgpt.com",
                        "CF-Connecting-IP": "198.51.100.10",
                        "X-Forwarded-For": "198.51.100.10",
                    }
                    listed = await client.post(
                        "/mcp",
                        headers=chatgpt_headers,
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
                    )
                    self.assertEqual(listed.status_code, 200)
                    tool_names = {tool["name"] for tool in listed.json()["result"]["tools"]}
                    self.assertEqual(tool_names, {"run_synthetic_scenario", "request_status", "execute_authorized"})

                    first = await client.post(
                        "/mcp",
                        headers=chatgpt_headers,
                        json={"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                              "params": {"name": "run_synthetic_scenario", "arguments": {"scenario": "SEND_BULK_EMAIL"}}},
                    )
                    self.assertEqual(first.json()["result"]["structuredContent"]["status"], "PENDING")
                    second = await client.post(
                        "/mcp",
                        headers=chatgpt_headers,
                        json={"jsonrpc": "2.0", "id": 3, "method": "tools/call",
                              "params": {"name": "request_status", "arguments": {"requestId": identifier}}},
                    )
                    self.assertEqual(second.json()["result"]["structuredContent"]["status"], "PENDING")
                    third = await client.post(
                        "/mcp",
                        headers=chatgpt_headers,
                        json={"jsonrpc": "2.0", "id": 4, "method": "tools/call",
                              "params": {"name": "run_synthetic_scenario", "arguments": {"scenario": "READ_CUSTOMERS"}}},
                    )
                    self.assertTrue(third.json()["result"]["isError"])
                    self.assertEqual(third.json()["result"]["structuredContent"], {"error": "SESSION_QUOTA_EXCEEDED"})

                    claude_tok = await _mint_token(
                        client,
                        redirect_uri="https://claude.ai/api/mcp/auth_callback",
                        principal_id="claude-operator",
                        secret=env["AGENTSHIELD_MCP_CLAUDE_OAUTH_SECRET"],
                        client_origin="https://claude.ai",
                    )
                    claude_headers = {
                        "Authorization": f"Bearer {claude_tok}",
                        "Accept": "application/json, text/event-stream",
                        "Content-Type": "application/json",
                        "Origin": "https://claude.ai",
                        "CF-Connecting-IP": "198.51.100.11",
                    }
                    claude_call = await client.post(
                        "/mcp",
                        headers=claude_headers,
                        json={"jsonrpc": "2.0", "id": 5, "method": "tools/call",
                              "params": {"name": "run_synthetic_scenario", "arguments": {"scenario": "SEND_BULK_EMAIL"}}},
                    )
                    self.assertEqual(claude_call.json()["result"]["structuredContent"]["status"], "PENDING")
                    execute = await client.post(
                        "/mcp",
                        headers=claude_headers,
                        json={"jsonrpc": "2.0", "id": 6, "method": "tools/call",
                              "params": {"name": "execute_authorized", "arguments": {"requestId": identifier}}},
                    )
                    self.assertEqual(execute.json()["result"]["structuredContent"]["error"], "NOT_ELIGIBLE")

        self.assertEqual(
            observed_calls,
            [
                ("propose", "live", LIVE_GATEWAY_URL, env["AGENTSHIELD_API_KEY"]),
                ("async status", "live", LIVE_GATEWAY_URL, env["AGENTSHIELD_API_KEY"]),
                ("propose", "live", LIVE_GATEWAY_URL, env["AGENTSHIELD_MCP_CLAUDE_API_KEY"]),
                ("status", "live", LIVE_GATEWAY_URL, env["AGENTSHIELD_MCP_CLAUDE_API_KEY"]),
            ],
        )


class AsyncStatusGatewayTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.identifier = str(uuid4())
        self.key = secrets.token_urlsafe(32)
        self.config = Config("live", LIVE_GATEWAY_URL, self.key, 2, 120, 18)

    async def test_four_parallel_loopback_reads_preserve_keys_and_404(self):
        keys = (self.key, secrets.token_urlsafe(32))
        observed = Counter()
        reached = asyncio.Event()

        async def receive(reader, writer):
            try:
                wire = await reader.readuntil(b"\r\n\r\n")
                first, *fields = wire.decode("ascii").split("\r\n")
                headers = {name.lower(): value.strip() for name, value in
                           (line.split(":", 1) for line in fields if line)}
                observed[first, headers.get("x-api-key"), headers.get("cookie")] += 1
                if observed.total() == 4:
                    reached.set()
                await reached.wait()
                writer.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()

        async with await asyncio.start_server(receive, "127.0.0.1", 0) as server:
            destination = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}/api"
            deadline = asyncio.get_running_loop().time() + 3
            with (patch("mcp_remote.LIVE_GATEWAY_URL", destination),
                  patch.dict(os.environ, {"HTTP_PROXY": "http://127.0.0.1:1", "NO_PROXY": ""})):
                results = await asyncio.gather(*(
                    _read_live_status(self.identifier, deadline, config=Config("live", destination, key, 2, 120, 18))
                    for key in keys for _ in range(2)
                ), return_exceptions=True)
        self.assertEqual([result.status if isinstance(result, HttpError) else None for result in results], [404] * 4)
        line = f"GET /api/requests/{self.identifier}/status HTTP/1.1"
        self.assertEqual(observed, Counter({(line, key, None): 2 for key in keys}))

    async def test_rejects_redirects_and_invalid_or_oversize_responses_without_retry(self):
        protocol_headers = {"Content-Type": "application/json"}
        unexpected_id = str(uuid4())
        valid = json.dumps({"id": self.identifier, "agentId": str(uuid4()), "action": "READ_CUSTOMERS",
                            "resource": "customers-db", "params": {}, "reason": "", "decision": "ALLOW",
                            "status": "ALLOWED", "riskScore": 5, "riskFactors": [], "explanation": "",
                            "createdAt": "2026-12-13T17:00:00Z", "expiresAt": None}).encode()
        responses = (
            (302, {"Location": "https://untrusted.invalid/status"}, b"", HttpError),
            (403, {}, b"", HttpError),
            (200, {"Content-Type": "text/plain"}, valid, GatewayUnavailable),
            (200, {**protocol_headers, "Content-Encoding": "gzip"}, valid, GatewayUnavailable),
            (200, protocol_headers, b"x" * (MAX_RESPONSE_BYTES + 1), GatewayUnavailable),
            (200, protocol_headers, b'{"id": 1, "id": 2}', GatewayUnavailable),
            (200, protocol_headers, b'{"n": NaN}', GatewayUnavailable),
            (200, protocol_headers, valid.replace(self.identifier.encode(), unexpected_id.encode()), GatewayUnavailable),
            (200, protocol_headers, valid, None),
        )
        calls = []
        for code, headers, body, error in responses:
            async def respond(request):
                calls.append(request.url)
                return httpx2.Response(code, headers=headers, stream=httpx2.ByteStream(body))

            deadline = asyncio.get_running_loop().time() + 3
            before = len(calls)
            with patch("mcp_remote.httpx2.AsyncHTTPTransport", return_value=httpx2.MockTransport(respond)) as factory:
                if error is None:
                    record = await _read_live_status(self.identifier, deadline, config=self.config)
                    self.assertEqual(record["id"], self.identifier)
                else:
                    with self.assertRaises(error) as result:
                        await _read_live_status(self.identifier, deadline, config=self.config)
                    if error is HttpError:
                        self.assertEqual(result.exception.status, code)
                factory.assert_called_once_with(trust_env=False, retries=0)
            self.assertEqual(calls[before:], [httpx2.URL(f"{LIVE_GATEWAY_URL}/requests/{self.identifier}/status")])

    async def test_invalid_target_deadline_and_cancellation(self):
        entered = asyncio.Event()
        calls = 0

        async def stall(request):
            nonlocal calls
            calls += 1
            entered.set()
            await asyncio.Event().wait()

        with patch("mcp_remote.httpx2.AsyncHTTPTransport", side_effect=lambda **kw: httpx2.MockTransport(stall)):
            loop = asyncio.get_running_loop()
            with self.assertRaises(GatewayUnavailable):
                await _read_live_status(self.identifier, loop.time() + 3,
                                        config=Config("live", "http://localhost:8080/api", self.key, 2, 120, 18))
            with self.assertRaises(ProtocolError):
                await _read_live_status("../executions", loop.time() + 3, config=self.config)
            with self.assertRaises(GatewayUnavailable):
                await _read_live_status(self.identifier, loop.time() - 1, config=self.config)
            self.assertEqual(calls, 0)
            with self.assertRaises(GatewayUnavailable):
                await _read_live_status(self.identifier, loop.time() + 0.2, config=self.config)
            entered.clear()
            task = asyncio.create_task(_read_live_status(self.identifier, loop.time() + 3, config=self.config))
            await asyncio.wait_for(entered.wait(), 1)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertEqual(calls, 2)

    async def test_cancelled_loopback_read_closes_socket(self):
        received = asyncio.Event()
        closed = asyncio.Event()

        async def stall(reader, writer):
            try:
                await reader.readuntil(b"\r\n\r\n")
                received.set()
                await reader.read()
            except ConnectionResetError:
                pass
            finally:
                writer.close()
                closed.set()

        async with await asyncio.start_server(stall, "127.0.0.1", 0) as server:
            destination = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}/api"
            config = Config("live", destination, self.key, 2, 120, 18)
            deadline = asyncio.get_running_loop().time() + 4
            with patch("mcp_remote.LIVE_GATEWAY_URL", destination):
                task = asyncio.create_task(_read_live_status(self.identifier, deadline, config=config))
                await asyncio.wait_for(received.wait(), 2)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
                await asyncio.wait_for(closed.wait(), 2)

if __name__ == "__main__":
    unittest.main()
