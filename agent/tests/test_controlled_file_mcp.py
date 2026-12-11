"""Exercise the real local MCP tool catalog with an isolated DTO/API double."""

import asyncio
from contextlib import asynccontextmanager
import os
from pathlib import Path
import secrets
import sys
import unittest
from uuid import uuid4

from mcp import ClientSession, StdioServerParameters, stdio_client

from controlled_file_mcp import ControlledFileClient, ControlledFileWorkflow, checked_request
from controlled_file_protocol import proposal_hash
from mcp_security import CallLimits, GatewayUnavailable
from transport import ProtocolError


HERE = Path(__file__).resolve().parent
REQUEST, AGENT, SANDBOX, EXECUTION = (str(uuid4()) for _ in range(4))
EXPIRY = "2099-01-01T00:00:00Z"
RESOURCE = "synthetic-file:report"


class ApiDouble:
    def __init__(self):
        self.reads = 0
        self.posts = 0
        self.row = None

    def send(self, method, path, expected, payload=None):
        if path == "/controlled-files/sandbox":
            assert (method, expected, payload) == ("GET", 200, None)
            return {"sandboxInstanceId": SANDBOX, "status": "ACTIVE", "workerConnected": True,
                    "fixtures": [{"fixtureId": "report", "resourceId": RESOURCE, "present": True,
                                  "reserved": False, "currentRevision": 0}]}
        if path == "/controlled-files/requests":
            assert (method, expected, set(payload)) == (
                "POST", 201, {"action", "resourceId", "sandboxInstanceId", "expectedRevision", "reason"})
            assert self.row is None
            self.row = {"id": REQUEST, "agentId": AGENT, "sandboxInstanceId": SANDBOX, "fixtureId": "report",
                        "resourceId": RESOURCE, "action": "FILE_UPDATE", "expectedRevision": 0, "status": "PENDING",
                        "decision": "HUMAN_APPROVAL", "expiresAt": EXPIRY, "reason": "Do not disclose",
                        "canonicalHash": proposal_hash(REQUEST, AGENT, SANDBOX, "FILE_UPDATE", RESOURCE, "report", 0)}
            assert payload["sandboxInstanceId"] == SANDBOX and payload["expectedRevision"] == 0
            return self.row.copy()
        if path == "/controlled-files/requests/" + REQUEST:
            assert (method, expected, payload) == ("GET", 200, None)
            self.reads += 1
            if self.reads == 2:
                self.row.update(status="APPROVED", approvedRequestHash=self.row["canonicalHash"])
            return self.row.copy()
        assert (method, path, expected, payload) == ("POST", "/controlled-files/executions/claim", 200,
                                                      {"requestId": REQUEST})
        self.posts += 1
        assert self.posts == 1 and self.row["status"] == "APPROVED"
        self.row.update(status="EXECUTED", execution={"executionId": EXECUTION, "status": "EXECUTED",
                                                       "receiptOutcome": "APPLIED", "beforeRevision": 0,
                                                       "afterRevision": 1})
        return self.row.copy()


async def serve_against_double():
    import mcp_server
    api = ControlledFileClient(ApiDouble())
    actions = {"file_propose": api.propose, "file_status": api.status, "file_claim": api.claim}

    async def gateway(operation, argument, deadline, *, config):
        assert config.base_url == "http://127.0.0.1:8080/api" and config.mode == "live"
        return actions[operation](argument)

    mcp_server.gateway_call = gateway
    await mcp_server.serve()


@asynccontextmanager
async def session(mode="live", enabled="true"):
    env = {"AGENTSHIELD_API_MODE": mode, "AGENTSHIELD_API_BASE_URL":
           ("http://127.0.0.1:8080/api" if mode == "live" else "http://127.0.0.1:8081/api"),
           "AGENTSHIELD_API_KEY": secrets.token_urlsafe(32), "AGENTSHIELD_MCP_CONTROLLED_FILES": enabled}
    code = f"import sys,asyncio;sys.path.insert(0,{str(HERE)!r});import test_controlled_file_mcp as t;asyncio.run(t.serve_against_double())"
    params = StdioServerParameters(command=sys.executable, args=["-B", "-c", code], env=env, cwd=HERE.parent)
    async with stdio_client(params) as streams, ClientSession(*streams, read_timeout_seconds=8) as client:
        await client.initialize()
        yield client


class LocalMcpTests(unittest.IsolatedAsyncioTestCase):
    async def test_lost_claim_response_cannot_trigger_a_second_post(self):
        api = ApiDouble()
        file_client = ControlledFileClient(api)
        file_client.propose({"action": "FILE_UPDATE", "resourceId": RESOURCE})
        api.row.update(status="APPROVED", approvedRequestHash=api.row["canonicalHash"])
        calls = []

        async def gateway(operation, argument, deadline):
            calls.append(operation)
            if operation == "file_claim":
                raise GatewayUnavailable()
            return file_client.status(argument)

        workflow = ControlledFileWorkflow(gateway, CallLimits())
        args = {"requestId": REQUEST}
        first = await workflow.invoke("execute_controlled_file", args)
        self.assertEqual(first["error"], "EXECUTION_UNRESOLVED")
        second = await workflow.invoke("execute_controlled_file", args)
        self.assertEqual(second["error"], "CLAIM_ALREADY_ATTEMPTED")
        self.assertEqual(calls, ["file_status", "file_claim", "file_status"])

    async def test_real_mcp_proposal_approval_gate_claim_and_replay(self):
        async with asyncio.timeout(18), session() as client:
            names = {tool.name for tool in (await client.list_tools()).tools}
            self.assertEqual(names, {"propose_controlled_file", "controlled_file_status", "execute_controlled_file",
                                     "run_synthetic_scenario", "request_status", "execute_authorized"})
            invalid = await client.call_tool("propose_controlled_file",
                {"action": "FILE_UPDATE", "resourceId": RESOURCE, "path": "outside"})
            self.assertEqual(invalid.structured_content["error"], "INVALID_ARGUMENTS")
            proposed = await client.call_tool("propose_controlled_file", {"action": "FILE_UPDATE", "resourceId": RESOURCE})
            row = proposed.structured_content
            self.assertEqual(row["status"], "PENDING")
            self.assertTrue({"agentId", "canonicalHash", "reason"}.isdisjoint(row))
            args = {"requestId": row["requestId"]}
            pending = await client.call_tool("execute_controlled_file", args)
            self.assertEqual(pending.structured_content["error"], "NOT_ELIGIBLE")
            applied = await client.call_tool("execute_controlled_file", args)
            self.assertEqual(applied.structured_content["execution"]["afterRevision"], 1)
            duplicate = await client.call_tool("execute_controlled_file", args)
            self.assertEqual(duplicate.structured_content["error"], "NOT_ELIGIBLE")

    async def test_catalog_is_unchanged_without_explicit_live_opt_in(self):
        for mode, opted_in in (("mock", "true"), ("live", "false")):
            async with asyncio.timeout(18), session(mode, opted_in) as client:
                self.assertEqual({tool.name for tool in (await client.list_tools()).tools},
                                 {"run_synthetic_scenario", "request_status", "execute_authorized"})

    def test_client_rejects_wrong_receipt_revision_and_approval_hash(self):
        api = ApiDouble()
        client = ControlledFileClient(api)
        client.propose({"action": "FILE_UPDATE", "resourceId": RESOURCE})
        api.row.update(status="APPROVED", approvedRequestHash="0" * 64)
        with self.assertRaises(ProtocolError):
            checked_request(api.row)
        api.row.update(approvedRequestHash=api.row["canonicalHash"])
        original = checked_request(api.row)
        client.claim(original)
        api.row["execution"]["afterRevision"] = 2
        with self.assertRaises(ProtocolError):
            checked_request(api.row)
