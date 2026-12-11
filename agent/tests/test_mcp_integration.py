"""Real SDK stdio calls, a disposable SQLite gateway, and an independent HTTP reviewer."""

import asyncio
from contextlib import AsyncExitStack, asynccontextmanager
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import secrets
import sys
import tempfile
import unittest
from urllib.request import Request, urlopen

from integration_demo import human_request
from tools import SCENARIOS

HERE = Path(__file__).resolve().parent


@asynccontextmanager
async def connection(key, url, errlog):
    from mcp import ClientSession, StdioServerParameters, stdio_client
    profile = StdioServerParameters(command=sys.executable, args=["-B", str(HERE.parent / "mcp_server.py")],
                                    env={"AGENTSHIELD_API_MODE": "mock", "AGENTSHIELD_API_BASE_URL": url,
                                         "AGENTSHIELD_API_KEY": key})
    async with stdio_client(profile, errlog=errlog) as streams:
        async with ClientSession(*streams, read_timeout_seconds=20) as session:
            await session.initialize()
            yield session


@unittest.skipUnless(importlib.util.find_spec("mcp"), "requires the dedicated MCP environment")
class ProtocolTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.owner, self.observer = (secrets.token_urlsafe(32) for _ in range(2))
        self.env = {"MOCK_JWT_SECRET": secrets.token_hex(32), "MOCK_ADMIN_PASSWORD": secrets.token_urlsafe(24),
                    "MOCK_APPROVER_PASSWORD": secrets.token_urlsafe(24)}
        self.gateway = await asyncio.create_subprocess_exec(
            "node", str(HERE / "mcp_demo_gateway.mjs"), stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        self.addAsyncCleanup(self.close_gateway)
        seed = {"digest": sha256(self.owner.encode()).hexdigest(),
                "observer": sha256(self.observer.encode()).hexdigest(), "env": self.env}
        info = await self.control(json.dumps(seed))
        self.url, self.owner_id = info["url"], info["owner"]
        self.assertRegex(self.url, r"^http://127\.0\.0\.1:\d+/api$")
        self.admin, self.reviewer = self.login("admin"), self.login("approver")
        self.errlog = tempfile.TemporaryFile(mode="w+", encoding="utf-8")
        self.addCleanup(self.errlog.close)

    def login(self, role):
        return human_request(self.url, "/auth/login", payload={
            "email": role + "@agentshield.local", "password": self.env["MOCK_" + role.upper() + "_PASSWORD"]})["token"]

    async def control(self, message):
        self.gateway.stdin.write((message + "\n").encode())
        await self.gateway.stdin.drain()
        return json.loads(await asyncio.wait_for(self.gateway.stdout.readline(), 15))

    async def close_gateway(self):
        self.gateway.stdin.close()
        await asyncio.wait_for(self.gateway.wait(), 10)
        self.assertEqual(self.gateway.returncode, 0)

    def decide(self, identifier, decision):
        return human_request(self.url, f"/approvals/{identifier}/decision", self.reviewer,
                             {"decision": decision, "comment": "Synthetic independent review."})

    async def invoke(self, session, tool, **arguments):
        result = await session.call_tool(tool, arguments)
        record = result.structured_content
        self.assertTrue(isinstance(record, dict))
        self.assertEqual(json.loads(result.content[0].text), record)
        self.assertEqual(result.is_error, "error" in record)
        self.assertTrue(record.keys() <= {"action", "decision", "status", "riskScore", "expiresAt", "requestId",
                                          "effectType", "executionId", "simulated", "error", "message", "httpStatus",
                                          "reconciled"})
        self.check_redaction(json.dumps(record))
        return record

    def check_redaction(self, text):
        self.assertFalse(any(value in text for value in
                             [self.owner, self.observer, self.admin, self.reviewer, *self.env.values()]))

    async def test_discovery_six_scenarios_and_persisted_effects(self):
        executed = []
        async with connection(self.owner, self.url, self.errlog) as session:
            tools = {t.name: t for t in (await session.list_tools()).tools}
            self.assertEqual(set(tools), {"request_status", "execute_authorized", "run_synthetic_scenario"})
            for name, tool in tools.items():
                self.assertEqual(tool.annotations.read_only_hint, name == "request_status")
                self.assertIs(tool.input_schema["additionalProperties"], False)
            self.assertEqual(tools["run_synthetic_scenario"].input_schema["properties"]["scenario"]["enum"],
                             [fixture.action for fixture in SCENARIOS])
            for fixture, score in zip(SCENARIOS, (65, 35, 5, 75, 90, None), strict=True):
                result = await self.invoke(session, "run_synthetic_scenario", scenario=fixture.action)
                identifier = result["requestId"]
                self.assertEqual((result["decision"], result["riskScore"]), (fixture.expected_decision, score))
                if fixture.expected_decision == "HUMAN_APPROVAL":
                    self.assertEqual(result["status"], "PENDING")
                    self.assertTrue(result["expiresAt"])
                    pending = await self.invoke(session, "execute_authorized", requestId=identifier)
                    self.assertEqual((pending["error"], pending["status"]), ("NOT_ELIGIBLE", "PENDING"))
                    grant = fixture.action == "SEND_BULK_EMAIL"
                    self.decide(identifier, "APPROVE" if grant else "REJECT")
                    status = await self.invoke(session, "request_status", requestId=identifier)
                    self.assertEqual(status["status"], "APPROVED" if grant else "REJECTED")
                    result = await self.invoke(session, "execute_authorized", requestId=identifier)
                expected = {"DELETE_FILE": "REJECTED", "CHANGE_SECURITY_SETTING": "BLOCKED"}.get(fixture.action, "EXECUTED")
                self.assertEqual((result["requestId"], result["status"]), (identifier, expected))
                if expected == "REJECTED":
                    self.assertEqual(result["error"], "NOT_ELIGIBLE")
                if expected == "EXECUTED":
                    self.assertIs(result["simulated"], True)
                    executed.append(identifier)
                replay = await self.invoke(session, "execute_authorized", requestId=identifier)
                self.assertEqual(replay["error"], "NOT_ELIGIBLE")
            self.assertEqual(await self.control("evidence"),
                             {"proposals": 6, "executions": 4, "effects": sorted(executed)})
            self.assertEqual(human_request(self.url, "/dashboard/stats", self.admin),
                             {"totalRequests": 6, "allowed": 3, "blocked": 1, "pending": 0, "executed": 4,
                              "riskDistribution": {"low": 1, "medium": 2, "high": 2}})
            self.assertEqual(human_request(self.url, "/requests?status=REJECTED", self.admin)["total"], 1)
            self.assertEqual(human_request(self.url, "/requests?status=BLOCKED", self.admin)["total"], 1)
            events = human_request(self.url, "/audit?eventType=REQUEST_EXECUTED", self.admin)["items"]
            self.assertEqual(sorted(event["requestId"] for event in events), sorted(executed))
        self.errlog.seek(0)
        self.check_redaction(self.errlog.read())

    async def test_invalid_arguments_ownership_race_and_revocation(self):
        async with AsyncExitStack() as stack:
            owner = await stack.enter_async_context(connection(self.owner, self.url, self.errlog))
            observer = await stack.enter_async_context(connection(self.observer, self.url, self.errlog))
            for tool, args in [("run_synthetic_scenario", {"scenario": "UNKNOWN"}),
                               ("run_synthetic_scenario", {"scenario": "READ_CUSTOMERS", "agentId": "unsupported"}),
                               ("request_status", {"requestId": "wrong"}),
                               ("request_status", {"requestId": "11111111-1111-1111-8111-111111111111"}),
                               ("approve_request", {"requestId": "11111111-1111-4111-8111-111111111111"})]:
                self.assertEqual((await self.invoke(owner, tool, **args))["error"], "INVALID_ARGUMENTS")
            self.assertEqual((await self.control("evidence"))["proposals"], 0)
            async def pending():
                return (await self.invoke(owner, "run_synthetic_scenario", scenario="SEND_BULK_EMAIL"))["requestId"]
            identifier = await pending()
            for tool in ("request_status", "execute_authorized"):
                self.assertEqual(await self.invoke(observer, tool, requestId=identifier),
                                 {"error": "GATEWAY_DENIED", "httpStatus": 403})
            self.decide(identifier, "APPROVE")
            race = await asyncio.gather(*(self.invoke(owner, "execute_authorized", requestId=identifier)
                                          for _ in range(2)))
            self.assertEqual(sum("executionId" in result for result in race), 1)
            self.assertEqual((await self.control("evidence"))["effects"], [identifier])
            other = await pending()
            self.decide(other, "APPROVE")
            change = Request(self.url + "/agents/" + self.owner_id + "/status", b'{"status":"DISABLED"}',
                             {"Authorization": "Bearer " + self.admin, "Content-Type": "application/json"}, method="PATCH")
            with urlopen(change, timeout=5) as response:
                self.assertEqual(response.status, 200)
            self.assertEqual((await self.invoke(owner, "execute_authorized", requestId=other))["httpStatus"], 403)
            self.assertEqual((await self.invoke(owner, "run_synthetic_scenario", scenario="READ_CUSTOMERS"))["status"], "BLOCKED")
            self.assertEqual((await self.control("evidence"))["effects"], [identifier])
        self.errlog.seek(0)
        self.check_redaction(self.errlog.read())

    async def test_expiry_and_ambiguous_committed_writes(self):
        async with connection(self.owner, self.url, self.errlog) as session:
            await self.control("drop-proposal")
            result = await self.invoke(session, "run_synthetic_scenario", scenario="READ_CUSTOMERS")
            self.assertEqual(result["error"], "PROPOSAL_OUTCOME_UNKNOWN")
            self.assertNotIn("requestId", result)
            self.assertEqual(await self.control("evidence"), {"proposals": 1, "executions": 0, "effects": []})
            await self.control("drop-execution")
            result = await self.invoke(session, "run_synthetic_scenario", scenario="DRAFT_EMAIL")
            self.assertEqual((result["reconciled"], result["status"]), (True, "EXECUTED"))
            effected = result["requestId"]
            pending = await self.invoke(session, "run_synthetic_scenario", scenario="SEND_BULK_EMAIL")
            self.decide(pending["requestId"], "APPROVE")
            await self.control("expire")
            result = await self.invoke(session, "execute_authorized", requestId=pending["requestId"])
            self.assertEqual((result["error"], result["status"]), ("NOT_ELIGIBLE", "EXPIRED"))
            self.assertEqual(await self.control("evidence"), {"proposals": 3, "executions": 1, "effects": [effected]})
