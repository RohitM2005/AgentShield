import asyncio
from contextlib import suppress
from functools import partial
import importlib.util
import io
import json
import os
from pathlib import Path
import secrets
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config import Config, ConfigError
from mcp_security import CallLimits, GatewayUnavailable, LIVE_GATEWAY_URL, gateway_call, process_config
from mcp_workflow import Workflow
from transport import HttpError


class WorkflowTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_arguments_make_zero_gateway_calls(self):
        async def unreachable(*args):
            self.fail("Unexpected gateway call")
        workflow = Workflow(call=unreachable)
        for arguments in ({"scenario": "other"}, {"scenario": ["READ_CUSTOMERS"]},
                          {"scenario": "DRAFT_EMAIL", "body": "private"}, {"scenario": "x" * 20000}):
            self.assertEqual(await workflow.invoke("run_synthetic_scenario", arguments),
                             {"error": "INVALID_ARGUMENTS"})
        for arguments in ({}, {"requestId": str(uuid4()), "agentId": "other"}, {"requestId": "invalid"},
                          {"requestId": "11111111-1111-1111-8111-111111111111"}):
            self.assertEqual(await workflow.invoke("execute_authorized", arguments), {"error": "INVALID_ARGUMENTS"})
        self.assertEqual(await workflow.invoke("approve_request", {"requestId": str(uuid4())}),
                         {"error": "INVALID_ARGUMENTS"})

    async def test_client_deadline_elapsed_and_conflict_expiry_during_execute(self):
        identifier = str(uuid4())

        async def expired_status(operation, argument, deadline):
            self.assertEqual(operation, "status")
            return dict(id=identifier, action="SEND_BULK_EMAIL", decision="HUMAN_APPROVAL", status="APPROVED",
                        riskScore=75, expiresAt="2000-01-01T00:00:00Z")

        elapsed = await Workflow(expired_status).invoke("execute_authorized", {"requestId": identifier})
        self.assertEqual((elapsed["status"], elapsed["error"]), ("APPROVED", "DEADLINE_ELAPSED"))

        for http_status, gateway_status in ((409, "EXECUTED"), (410, "EXPIRED")):
            calls = []

            async def race_or_expire(operation, argument, deadline):
                calls.append(operation)
                if operation == "status" and len(calls) == 1:
                    return dict(id=identifier, action="SEND_BULK_EMAIL", decision="HUMAN_APPROVAL",
                                status="APPROVED", riskScore=75, expiresAt="2100-01-01T00:00:00Z")
                if operation == "execute":
                    raise HttpError(http_status)
                return dict(id=identifier, action="SEND_BULK_EMAIL", decision="HUMAN_APPROVAL",
                            status=gateway_status, riskScore=75, expiresAt="2100-01-01T00:00:00Z")

            outcome = await Workflow(race_or_expire).invoke("execute_authorized", {"requestId": identifier})
            self.assertEqual(calls, ["status", "execute", "status"])
            self.assertEqual((outcome["error"], outcome["httpStatus"], outcome["status"]),
                             ("GATEWAY_DENIED", http_status, gateway_status))

    async def test_propose_http_401_denies_cleanly_while_500_stays_unknown(self):
        async def deny(operation, argument, deadline):
            raise HttpError(401)

        self.assertEqual(await Workflow(deny).invoke("run_synthetic_scenario", {"scenario": "DRAFT_EMAIL"}),
                         {"error": "GATEWAY_DENIED", "httpStatus": 401})

        async def server_err(operation, argument, deadline):
            raise HttpError(500)

        self.assertEqual((await Workflow(server_err).invoke("run_synthetic_scenario", {"scenario": "DRAFT_EMAIL"}))["error"],
                         "PROPOSAL_OUTCOME_UNKNOWN")

    async def test_rate_window_and_no_waiting_queue(self):
        now = [0]
        entered, release = asyncio.Event(), asyncio.Event()
        identifier = str(uuid4())

        async def read(*args):
            entered.set()
            await release.wait()
            return dict(id=identifier, action="DELETE_FILE", decision="HUMAN_APPROVAL", status="PENDING",
                        expiresAt="2100-01-01T00:00:00Z", riskScore=90)

        workflow = Workflow(call=read, limits=CallLimits(1, 1, lambda: now[0]))
        async def query():
            return await workflow.invoke("request_status", {"requestId": identifier})
        task = asyncio.create_task(query())
        await entered.wait()
        self.assertEqual(await query(), {"error": "CALL_LIMIT"})
        release.set()
        self.assertEqual((await task)["status"], "PENDING")
        self.assertEqual(await query(), {"error": "CALL_LIMIT"})
        now[0] = 60
        self.assertEqual((await query())["status"], "PENDING")

    async def test_lost_reads_and_writes_have_safe_fixed_output(self):
        secret = secrets.token_urlsafe(32)
        calls = []
        async def lost(operation, argument, deadline):
            calls.append(operation)
            raise GatewayUnavailable(secret)
        workflow = Workflow(call=lost)
        result = await workflow.invoke("run_synthetic_scenario", {"scenario": "DRAFT_EMAIL"})
        self.assertEqual(result["error"], "PROPOSAL_OUTCOME_UNKNOWN")
        self.assertEqual(calls, ["propose"])
        self.assertNotIn(secret, json.dumps(result))
        self.assertEqual(await workflow.invoke("request_status", {"requestId": str(uuid4())}),
                         {"error": "GATEWAY_UNAVAILABLE"})

    async def test_uncertain_execution_without_status_preserves_id_and_stops(self):
        identifier = str(uuid4())
        calls = []
        async def gateway(operation, argument, deadline):
            calls.append(operation)
            if len(calls) == 1:
                return dict(id=identifier, action="DRAFT_EMAIL", decision="ALLOW", status="ALLOWED",
                            riskScore=5, expiresAt=None)
            raise GatewayUnavailable()
        result = await Workflow(gateway).invoke("execute_authorized", {"requestId": identifier})
        self.assertEqual(calls, ["status", "execute", "status"])
        self.assertEqual((result["requestId"], result["error"]), (identifier, "EXECUTION_UNCONFIRMED"))
        self.assertNotIn("status", result)

    async def test_in_progress_and_failed_states_never_dispatch_execution(self):
        identifier = str(uuid4())
        for status in ("EXECUTING", "FAILED"):
            async def inspect(operation, argument, deadline):
                self.assertEqual(operation, "status")
                return dict(id=identifier, action="DRAFT_EMAIL", decision="ALLOW", status=status,
                            riskScore=5, expiresAt=None)
            result = await Workflow(inspect).invoke("execute_authorized", {"requestId": identifier})
            self.assertEqual((result["status"], result["error"]), (status, "NOT_ELIGIBLE"))

    async def test_confirmed_failure_suppresses_sensitive_handler_message(self):
        identifier = str(uuid4())
        calls = []
        async def gateway(operation, argument, deadline):
            calls.append(operation)
            if operation == "status":
                return dict(id=identifier, action="DRAFT_EMAIL", decision="ALLOW", status="ALLOWED",
                            riskScore=5, expiresAt=None)
            return {"executionId": str(uuid4()), "status": "FAILED",
                    "error": {"code": "demo", "message": "raw internal details", "retryable": False}}
        result = await Workflow(gateway).invoke("execute_authorized", {"requestId": identifier})
        self.assertEqual(calls, ["status", "execute"])
        self.assertEqual((result["status"], result["error"]), ("FAILED", "EXECUTION_FAILED"))
        self.assertNotIn("raw internal details", json.dumps(result))

    async def test_wall_deadline_terminates_worker_and_recovers_capacity(self):
        connected, disconnected = asyncio.Event(), asyncio.Event()
        async def stall(reader, writer):
            await reader.readuntil(b"\r\n\r\n")
            connected.set()
            # Reaping a blocked worker can close its socket with EOF or a Windows reset.
            with suppress(ConnectionResetError):
                await reader.read()
            writer.close()
            with suppress(ConnectionResetError):
                await writer.wait_closed()
            disconnected.set()
        server = await asyncio.start_server(stall, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        env = {"AGENTSHIELD_API_MODE": "mock", "AGENTSHIELD_API_BASE_URL": f"http://127.0.0.1:{port}/api",
               "AGENTSHIELD_API_KEY": secrets.token_urlsafe(32), "AGENT_HTTP_TIMEOUT_SECONDS": "30"}
        async with server:
            with patch.dict(os.environ, env):
                workflow = Workflow(partial(gateway_call, config=process_config()), limits=CallLimits(1), seconds=2)
                async def submit():
                    return await workflow.invoke("run_synthetic_scenario", {"scenario": "READ_CUSTOMERS"})
                start = asyncio.get_running_loop().time()
                task = asyncio.create_task(submit())
                await asyncio.wait_for(connected.wait(), 1.8)
                self.assertEqual(await submit(), {"error": "CALL_LIMIT"})
                self.assertEqual((await asyncio.wait_for(task, 4))["error"], "PROPOSAL_OUTCOME_UNKNOWN")
                await asyncio.wait_for(disconnected.wait(), 2)
                self.assertLess(asyncio.get_running_loop().time() - start, 5)
                self.assertEqual(workflow.limits.active, 0)

    def test_process_profile_is_private_explicit_and_loopback_only(self):
        with patch.dict(os.environ, {}, clear=True), self.assertRaises(ConfigError):
            process_config()
        for mode, url, key in (("live", "http://127.0.0.1:8081/api", "fixture"),
                               ("mock", LIVE_GATEWAY_URL, "fixture"),
                               ("mock", "https://remote.example/api", "fixture"),
                               ("mock", "http://127.0.0.1:8081/api", "human.role.signature")):
            with patch.dict(os.environ, {"AGENTSHIELD_API_MODE": mode, "AGENTSHIELD_API_BASE_URL": url,
                                         "AGENTSHIELD_API_KEY": key}), self.assertRaises(ConfigError):
                process_config()

    async def test_local_live_worker_is_pinned_and_preserves_its_scoped_key(self):
        key = secrets.token_urlsafe(32)
        env = {"AGENTSHIELD_API_MODE": "live", "AGENTSHIELD_API_BASE_URL": LIVE_GATEWAY_URL,
               "AGENTSHIELD_API_KEY": key}
        with patch.dict(os.environ, env, clear=True):
            config = process_config()
        self.assertEqual((config.mode, config.base_url), ("live", LIVE_GATEWAY_URL))
        deadline = asyncio.get_running_loop().time() + 5
        process = SimpleNamespace(returncode=0, communicate=AsyncMock(return_value=(b'{"record":{}}', b"")))
        request_id = str(uuid4())
        with patch("mcp_security.asyncio.create_subprocess_exec", return_value=process) as spawn:
            self.assertEqual(await gateway_call("status", request_id, deadline, config=config), {})
            child_env = spawn.call_args.kwargs["env"]
            self.assertTrue(all(child_env[name] == value for name, value in env.items()))
            self.assertNotIn(key, spawn.call_args.args)
            process.communicate.assert_awaited_once_with(json.dumps(request_id).encode())
            for invalid in ("http://localhost:8080/api", LIVE_GATEWAY_URL + "/", LIVE_GATEWAY_URL + "?x=1",
                            "http://user@127.0.0.1:8080/api", "http://127.0.0.1:8871/api"):
                with self.subTest(destination=invalid), self.assertRaises(ConfigError):
                    await gateway_call("status", request_id, deadline,
                                       config=Config("live", invalid, key, 2, 120, 5))
            spawn.assert_awaited_once()
        with patch.dict(os.environ, {**env, "AGENTSHIELD_MCP_PUBLIC_ORIGIN": "https://demo.example"},
                        clear=True), self.assertRaises(ConfigError):
            process_config()

    @unittest.skipUnless(importlib.util.find_spec("mcp"),
                         "requires the dedicated MCP environment")
    async def test_oversized_frame_ends_input_before_decoding(self):
        from mcp_server import input_frames, MAX_FRAME
        stream = io.BytesIO(b"{}\n" + b"x" * (MAX_FRAME + 1) + b"\n{}\n")
        self.assertEqual([frame async for frame in input_frames(stream)], ["{}\n"])
