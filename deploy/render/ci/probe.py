"""Probe the actual proxied cloud image, using only disposable CI credentials."""

import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import json
import os
import re
import secrets
import sys
import time
from urllib.parse import parse_qs, urlencode, urlsplit

ORIGIN = os.environ["CI_PUBLIC_ORIGIN"]
RESOURCE = ORIGIN + "/mcp"
EXPECTED_TOOLS = {"run_synthetic_scenario", "request_status", "execute_authorized"}
MISSING_UUID = "00000000-0000-4000-8000-000000000001"


def require(condition, stage):
    if not condition:
        raise RuntimeError(stage)


def request(method, path, *, headers=None, payload=None, form=None):
    forwarded = {"Host": urlsplit(ORIGIN).netloc, "Accept": "application/json, text/event-stream"}
    forwarded.update(headers or {})
    content = None
    if payload is not None:
        forwarded["Content-Type"] = "application/json"
        content = json.dumps(payload).encode()
    if form is not None:
        forwarded["Content-Type"] = "application/x-www-form-urlencoded"
        content = urlencode(form).encode()
    connection = http.client.HTTPConnection("gateway", 10000, timeout=25)
    try:
        connection.request(method, path, body=content, headers=forwarded)
        response = connection.getresponse()
        return response.status, {k.lower(): v for k, v in response.getheaders()}, response.read(64000)
    finally:
        connection.close()


def wait_for_readiness():
    start = time.monotonic()
    last_report = None
    last_state = None
    while time.monotonic() - start < 300:
        try:
            status, _, body = request("GET", "/healthz")
            if status == 200 and body == b"ready\n":
                return time.monotonic() - start
            state = "starting" if status == 503 and body == b"starting\n" else "unexpected response"
            observation = f"HTTP {status}, {state}"
        except (OSError, http.client.HTTPException) as error:
            observation = f"transport error ({type(error).__name__})"
        elapsed = time.monotonic() - start
        if last_report is None or observation != last_state or elapsed - last_report >= 30:
            print(f"Proxied /healthz at {elapsed:.1f} seconds: {observation}", flush=True)
            last_report, last_state = elapsed, observation
        time.sleep(1)
    raise RuntimeError(f"Cold-start readiness deadline exceeded at {time.monotonic() - start:.1f} seconds")


def login_failure(status):
    if status >= 500:
        if status in (502, 503, 504):
            return "upstream unavailable"
        return "server error"
    return {400: "invalid request", 401: "authentication rejected", 403: "forbidden",
            429: "rate limited"}.get(status, "unexpected HTTP status")


def api_headers():
    frontend = os.environ["CI_FRONTEND_ORIGIN"]
    status, _, _ = request("GET", "/api/policies")
    require(status == 401, "Unauthenticated API protection failed")
    start = time.monotonic()
    try:
        status, headers, body = request("POST", "/api/auth/login", headers={"Origin": frontend},
            payload={"email": os.environ["CI_ADMIN_EMAIL"], "password": os.environ["CI_ADMIN_PASSWORD"]})
    except (OSError, http.client.HTTPException) as error:
        category = "request timeout" if isinstance(error, TimeoutError) else "transport error"
        print(f"Login HTTP status: unavailable after {time.monotonic() - start:.1f} seconds")
        print("Login Access-Control-Allow-Origin: unavailable, exact match unavailable")
        raise RuntimeError(f"Authenticated API login failed: {category}") from None
    print(f"Login HTTP status: {status} after {time.monotonic() - start:.1f} seconds")
    cors_origin = headers.get("access-control-allow-origin")
    presence = "present" if cors_origin is not None else "missing"
    match = "yes" if cors_origin == frontend else "no"
    print(f"Login Access-Control-Allow-Origin: {presence}, exact match {match}")
    if status != 200:
        raise RuntimeError(f"Authenticated API login failed: {login_failure(status)}")
    require(cors_origin == frontend, "Login CORS origin missing or not an exact match")
    return {"Authorization": "Bearer " + json.loads(body)["token"], "Origin": frontend}


def authorize(operator, client_origin, redirect_path, secret):
    redirect = client_origin + redirect_path
    status, _, body = request("POST", "/register", payload={
        "client_name": "Isolated " + operator, "redirect_uris": [redirect],
        "token_endpoint_auth_method": "none", "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
    })
    require(status == 201, operator + " registration")
    client_id = json.loads(body)["client_id"]
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    authorization = urlencode({
        "response_type": "code", "client_id": client_id, "redirect_uri": redirect,
        "code_challenge": challenge, "code_challenge_method": "S256", "scope": "agentshield:tools",
        "state": "private-ci", "resource": RESOURCE,
    })
    status, headers, _ = request("GET", "/authorize?" + authorization)
    require(status == 302, operator + " authorization")
    url = urlsplit(headers["location"])
    require(f"{url.scheme}://{url.netloc}" == ORIGIN and url.path == "/oauth/consent", operator + " consent URL")
    status, _, body = request("GET", url.path + "?" + url.query)
    require(status == 200, operator + " consent form")
    text = body.decode()
    form = {key: re.search(r'name="' + key + r'"\s+value="([^"]+)"', text)[1] for key in ("tx", "csrf_token")}
    form.update(principal_id=operator, passphrase=secret, decision="approve")
    status, headers, _ = request("POST", "/oauth/consent", form=form, headers={"Origin": ORIGIN})
    require(status == 302, operator + " consent result")
    url = urlsplit(headers["location"])
    require(f"{url.scheme}://{url.netloc}{url.path}" == redirect, operator + " redirect validation")
    code = parse_qs(url.query)["code"][0]
    status, _, body = request("POST", "/token", headers={"Origin": client_origin},
        form={"grant_type": "authorization_code", "client_id": client_id, "code": code,
              "redirect_uri": redirect, "resource": RESOURCE, "code_verifier": verifier})
    require(status == 200, operator + " PKCE token exchange")
    issued = json.loads(body)
    require(issued["scope"] == "agentshield:tools", operator + " OAuth scope")
    return {"Authorization": "Bearer " + issued["access_token"], "Origin": client_origin}


def rpc(method, params, headers, request_id=1):
    payload = {"jsonrpc": "2.0", "method": method, "params": params}
    if request_id is not None:
        payload["id"] = request_id
    status, _, body = request("POST", "/mcp", headers=headers, payload=payload)
    if request_id is None:
        require(status == 202, "MCP initialization notification")
        return None
    require(status == 200, "MCP " + method + " HTTP result")
    return json.loads(body)["result"]


def discover(headers):
    result = rpc("initialize", {"protocolVersion": "2025-11-25", "capabilities": {},
        "clientInfo": {"name": "private-cloud-ci", "version": "1"}}, headers)
    headers["MCP-Protocol-Version"] = result["protocolVersion"]
    rpc("notifications/initialized", {}, headers, request_id=None)
    listed = rpc("tools/list", {}, headers)
    require({t["name"] for t in listed["tools"]} == EXPECTED_TOOLS, "Canonical MCP tool catalog")


def read_only_status(headers, number):
    result = rpc("tools/call", {"name": "request_status", "arguments": {"requestId": MISSING_UUID}},
        headers, request_id=number)
    payload = result["structuredContent"]
    require(payload.get("error") == "GATEWAY_DENIED" and payload.get("httpStatus") == 404,
            "Read-only gateway status for a missing UUID")


def check():
    status, headers, _ = request("GET", "/mcp")
    require(status == 401 and ORIGIN + "/.well-known/oauth-protected-resource/mcp"
            in headers.get("www-authenticate", ""), "Unauthenticated MCP challenge")
    status, _, data = request("GET", "/.well-known/oauth-protected-resource/mcp")
    require(status == 200 and json.loads(data)["resource"] == RESOURCE, "MCP protected resource metadata")
    status, _, data = request("GET", "/.well-known/oauth-authorization-server")
    require(status == 200, "OAuth discovery")
    auth_metadata = json.loads(data)
    require(auth_metadata["issuer"] == ORIGIN and "S256" in auth_metadata["code_challenge_methods_supported"],
            "OAuth issuer and PKCE discovery")
    headers = api_headers()
    status, _, body = request("GET", "/api/policies", headers=headers)
    require(status == 200 and json.loads(body)["total"] > 0, "Authenticated API policy listing")
    print("Read-only Spring API, exact CORS and OAuth routing passed.")
    chatgpt = authorize("chatgpt-operator", "https://chatgpt.com", "/connector_platform_oauth_redirect",
                         os.environ["CI_CHATGPT_OAUTH"])
    claude = authorize("claude-operator", "https://claude.ai", "/api/mcp/auth_callback",
                        os.environ["CI_CLAUDE_OAUTH"])
    for identity in (chatgpt, claude):
        discover(identity)
    print("Both operators completed authenticated initialization and exact three-tool discovery.")
    with ThreadPoolExecutor(max_workers=4) as workers:
        calls = [workers.submit(read_only_status, headers, n) for n, headers
                 in enumerate((chatgpt, chatgpt, claude, claude), start=10)]
        for call in calls:
            call.result()
    print("Four concurrent read-only MCP calls reached the authenticated gateway.")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--ready"]:
            print(f"Container readiness passed in {wait_for_readiness():.1f} seconds.")
        else:
            check()
    except RuntimeError as error:
        print(f"Verification gate failed: {error}", file=sys.stderr)
        raise SystemExit(1) from None
    except (KeyError, ValueError, TypeError, OSError, http.client.HTTPException, AttributeError):
        print("Verification failed while parsing a private response or preparing the probe.", file=sys.stderr)
        raise SystemExit(1) from None
