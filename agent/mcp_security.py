"""Local process identity, admission control and disposable gateway I/O workers."""

import asyncio
from collections import deque
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import sys
from time import monotonic

from agentshield_client import GovernanceClient
from config import Config, ConfigError
from transport import AgentError, HttpError, HttpTransport


LIVE_GATEWAY_URL = "http://127.0.0.1:8080/api"


def mcp_gateway_url(mode, url):
    """Validate the raw destination before any normalization or credential forwarding."""
    if mode == "live":
        if url != LIVE_GATEWAY_URL:
            raise ConfigError("Local live MCP requires http://127.0.0.1:8080/api exactly.")
        return LIVE_GATEWAY_URL
    if mode != "mock":
        raise ConfigError("Set AGENTSHIELD_API_MODE explicitly to mock or live.")
    match = re.fullmatch(r"http://127\.0\.0\.1:([1-9][0-9]{0,4})/api/?", url or "")
    if not match or not 1 <= int(match[1]) <= 65535 or match[1] == "8080":
        raise ConfigError("Mock MCP requires an explicit numeric loopback mock URL on a port other than 8080.")
    return f"http://127.0.0.1:{match[1]}/api"


def process_config():
    mode = os.environ.get("AGENTSHIELD_API_MODE")
    if mode == "live" and os.environ.get("AGENTSHIELD_MCP_PUBLIC_ORIGIN"):
        raise ConfigError("Live MCP cannot use a public origin.")
    mcp_gateway_url(mode, os.environ.get("AGENTSHIELD_API_BASE_URL"))
    # Supplying the null device explicitly prevents falling back to the CLI's .env.
    return Config.load(os.environ, env_file=os.devnull)


class AdmissionError(Exception):
    pass


class CallLimits:
    """One instance per operator-bound identity, used within one event loop."""

    def __init__(self, concurrency=2, calls_per_minute=30, clock=monotonic):
        self.concurrency = concurrency
        self.calls_per_minute = calls_per_minute
        self.clock = clock
        self.starts = deque()
        self.active = 0

    @contextmanager
    def admit(self):
        now = self.clock()
        while self.starts and self.starts[0] <= now - 60:
            self.starts.popleft()
        if len(self.starts) >= self.calls_per_minute or self.active >= self.concurrency:
            raise AdmissionError()
        self.starts.append(now)
        self.active += 1
        try:
            yield
        finally:
            self.active -= 1


class GatewayUnavailable(Exception):
    """No reliable gateway response. Never include untrusted exception text."""


async def gateway_call(operation, argument, deadline, *, config):
    """One request per worker. Reap the process before releasing its admission slot."""
    if asyncio.get_running_loop().time() >= deadline:
        raise GatewayUnavailable()
    destination = mcp_gateway_url(config.mode, config.base_url)
    env = {k: os.environ[k] for k in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP") if k in os.environ}
    env.update(AGENTSHIELD_API_MODE=config.mode, AGENTSHIELD_API_BASE_URL=destination,
               AGENTSHIELD_API_KEY=config.api_key, AGENT_HTTP_TIMEOUT_SECONDS=str(config.http_timeout))
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-E", "-s", "-B", str(Path(__file__).resolve()), operation, env=env,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        if asyncio.get_running_loop().time() >= deadline:
            raise GatewayUnavailable()
        async with asyncio.timeout_at(deadline):
            output, _ = await process.communicate(json.dumps(argument).encode("utf-8"))
        if process.returncode:
            raise GatewayUnavailable()
        reply = json.loads(output)
        if "http" in reply:
            raise HttpError(reply["http"])
        if "record" not in reply:
            raise GatewayUnavailable()
        return reply["record"]
    except (TimeoutError, OSError, ValueError) as error:
        raise GatewayUnavailable() from error
    finally:
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.communicate()


def worker(operation):
    try:
        config = process_config()
        transport = HttpTransport(config)
        if operation in {"file_propose", "file_status", "file_claim"}:
            if config.mode != "live":
                return {"unavailable": True}
            from controlled_file_mcp import ControlledFileClient
            client = ControlledFileClient(transport)
            actions = {"file_propose": client.propose, "file_status": client.status, "file_claim": client.claim}
        else:
            client = GovernanceClient(transport)
            actions = {"propose": client.propose, "status": client.status, "execute": client.execute}
        argument = json.load(sys.stdin.buffer)
        return {"record": actions[operation](argument)}
    except HttpError as error:
        return {"http": error.status}
    except (KeyError, ValueError, AgentError):
        return {"unavailable": True}


if __name__ == "__main__":
    # Only the parent adapter uses these private pipes; MCP never sees their contents.
    sys.stdout.buffer.write(json.dumps(worker(sys.argv[1])).encode("utf-8"))
