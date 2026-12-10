from contextlib import redirect_stdout
from datetime import datetime, timezone
from email.message import Message
import io
import json
from pathlib import Path
import secrets
import tempfile
import unittest
from urllib.error import HTTPError, URLError

from agent import Agent
from agentshield_client import GovernanceClient
from config import Config, ConfigError, DEFAULT_URLS
from contract import validate_proposal
from scenario_demo import main
from tools import SCENARIOS
from transport import HttpError, HttpTransport, NoRedirect, ProtocolError, TransportError


ID = "33333333-3333-4333-8333-333333333333"
AGENT_ID = "22222222-2222-4222-8222-222222222222"
WHEN = "2026-12-10T12:00:00Z"
DEADLINE = "2026-12-10T12:15:00Z"
KEY = secrets.token_urlsafe(32)


def response(scenario, decision, status, **overrides):
    return dict(id=ID, agentId=AGENT_ID, action=scenario.action, resource=scenario.resource, params={},
                reason="[redacted]", decision=decision, status=status, riskScore=None, riskFactors=[],
                explanation="Synthetic gateway explanation", createdAt=WHEN,
                expiresAt=DEADLINE if decision == "HUMAN_APPROVAL" else None) | overrides


def executed(effect="SANDBOX_DB_READ"):
    return dict(executionId="44444444-4444-4444-8444-444444444444", requestId=ID,
                status="EXECUTED", executedAt=WHEN,
                result=dict(summary="Synthetic effect", effectType=effect, simulated=True))


class FakeTransport:
    def __init__(self, *results):
        self.calls = []
        self.results = list(results)

    def send(self, method, path, expected, payload=None, timeout=None):
        self.calls.append((method, path, expected, payload, timeout))
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


class ConfigTests(unittest.TestCase):
    def values(self, **overrides):
        with tempfile.TemporaryDirectory() as directory:
            return Config.load({"AGENTSHIELD_API_KEY": KEY} | overrides, Path(directory) / ".env")

    def test_defaults_and_explicit_live_address(self):
        self.assertEqual(self.values().base_url, DEFAULT_URLS["mock"])
        self.assertEqual(self.values(AGENTSHIELD_API_MODE="live").base_url, DEFAULT_URLS["live"])
        self.assertEqual(self.values(AGENTSHIELD_API_BASE_URL="http://localhost:8081/api/").base_url, DEFAULT_URLS["mock"])
        self.assertEqual(self.values(AGENTSHIELD_API_BASE_URL="https://example.test/api").base_url, "https://example.test/api")
        self.assertNotIn(KEY, repr(self.values()))
        with self.assertRaises(ConfigError):
            self.values(AGENTSHIELD_API_MODE="live", AGENTSHIELD_API_BASE_URL=DEFAULT_URLS["mock"])

    def test_rejects_invalid_configuration_and_suppresses_values(self):
        for overrides in [
            {"AGENTSHIELD_API_KEY": ""}, {"AGENTSHIELD_API_KEY": KEY + "\nHeader"},
            {"AGENTSHIELD_API_KEY": "sample.jwt.token"}, {"AGENTSHIELD_API_MODE": "other"},
            {"AGENTSHIELD_API_BASE_URL": "http://example.test/api"},
            {"AGENTSHIELD_API_BASE_URL": "https://user:" + KEY + "@example.test/api"},
            {"AGENTSHIELD_API_BASE_URL": "https://example.test/api?key=" + KEY},
            {"AGENTSHIELD_API_BASE_URL": "http://127.0.0.1:99999/api"},
            {"AGENT_POLL_INTERVAL_SECONDS": "NaN"}, {"AGENT_POLL_TIMEOUT_SECONDS": "901"},
        ]:
            with self.assertRaises(ConfigError) as error:
                self.values(**overrides)
            self.assertNotIn(KEY, str(error.exception))

    def test_private_file_and_process_override(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / ".env"
            path.write_text("AGENTSHIELD_API_KEY=" + KEY + "\nAGENT_POLL_TIMEOUT_SECONDS=12\n", encoding="utf-8")
            self.assertEqual(Config.load({"AGENT_POLL_TIMEOUT_SECONDS": "9"}, path).poll_timeout, 9)


class TransportTests(unittest.TestCase):
    def setUp(self):
        self.cfg = Config("live", DEFAULT_URLS["live"], KEY, 1, 3, 10)

    def test_agent_header_and_no_human_authorization(self):
        class Opener:
            def open(inner, request, timeout):
                self.assertTrue(request.get_header("X-api-key") == KEY)
                self.assertIsNone(request.get_header("Authorization"))
                self.assertEqual(timeout, 1)
                self.assertEqual(request.full_url, DEFAULT_URLS["live"] + "/requests")
                self.assertEqual(json.loads(request.data), {"test": True})
                headers = Message()
                headers["Content-Type"] = "application/json"
                stream = io.BytesIO(b'{"accepted":true}')
                stream.headers, stream.status = headers, 201
                return stream

        self.assertEqual(HttpTransport(self.cfg, Opener()).send("POST", "/requests", 201, {"test": True}, 1),
                         {"accepted": True})

    def test_network_failure_and_http_errors_are_safe_and_never_fall_back(self):
        class Opener:
            def open(inner, req, timeout):
                seen.append(req.full_url)
                raise URLError(KEY)
        seen = []
        with self.assertRaises(TransportError) as error:
            HttpTransport(self.cfg, Opener()).send("POST", "/executions", 200, {"requestId": ID})
        self.assertNotIn(KEY, str(error.exception))
        self.assertEqual(seen, [DEFAULT_URLS["live"] + "/executions"])
        for status in (400, 401, 403, 404, 409, 410, 500):
            class ErrorOpener:
                def open(inner, request, timeout):
                    raise HTTPError(request.full_url, status, KEY, Message(), io.BytesIO(KEY.encode()))
            with self.assertRaises(HttpError) as error:
                HttpTransport(self.cfg, ErrorOpener()).send("GET", "/requests/" + ID + "/status", 200)
            self.assertEqual(error.exception.status, status)
            self.assertNotIn(KEY, str(error.exception))
        self.assertIsNone(NoRedirect().redirect_request(None, None, 307, "", {}, "https://example.test"))

    def test_invalid_json_duplicate_keys_and_unexpected_type_fail_closed(self):
        for content, content_type in [(b"{", "application/json"), (b'{"id":1,"id":2}', "application/json"),
                                      (b"{}", "text/html"), (b'{"risk":NaN}', "application/json")]:
            class Opener:
                def open(inner, request, timeout):
                    stream = io.BytesIO(content)
                    stream.status, stream.headers = 200, Message()
                    stream.headers["Content-Type"] = content_type
                    return stream
            with self.assertRaises(ProtocolError):
                HttpTransport(self.cfg, Opener()).send("GET", "/requests/" + ID + "/status", 200)


class WorkflowTests(unittest.TestCase):
    def setup_agent(self, *results):
        self.transport = FakeTransport(*results)
        self.messages = []
        self.seconds = 0
        config = Config("mock", DEFAULT_URLS["mock"], KEY, 1, 3, 10)
        self.client = GovernanceClient(self.transport)
        self.agent = Agent(self.client, config, self.messages.append, lambda: self.seconds, self.advance,
                           lambda: datetime(2026, 12, 10, 12, tzinfo=timezone.utc))

    def advance(self, seconds):
        self.seconds += seconds

    def writes(self):
        return [(path, payload) for method, path, _status, payload, _timeout in self.transport.calls if method == "POST"]

    def test_all_six_definitions_and_exact_payload_schema(self):
        self.assertEqual(len(SCENARIOS), 6)
        self.assertEqual({s.action for s in SCENARIOS}, {"READ_CUSTOMERS", "UPDATE_REPORT", "DRAFT_EMAIL",
                         "SEND_BULK_EMAIL", "DELETE_FILE", "CHANGE_SECURITY_SETTING"})
        for scenario in SCENARIOS:
            payload = scenario.proposal()
            self.assertEqual(set(payload), {"action", "resource", "params", "reason"})
            validate_proposal(payload)
        self.setup_agent()
        for bad in [SCENARIOS[0].proposal() | {"agentId": AGENT_ID},
                    SCENARIOS[0].proposal() | {"resource": "security-config"},
                    SCENARIOS[0].proposal() | {"params": {"filter": "ACTIVE", "limit": True}}]:
            with self.assertRaises(ProtocolError):
                self.client.propose(bad)
        self.assertEqual(self.transport.calls, [])

    def test_allow_and_execution_payload_use_original_request_only(self):
        scenario = SCENARIOS[0]
        self.setup_agent(response(scenario, "ALLOW", "ALLOWED"), executed())
        self.assertTrue(self.agent.run(scenario))
        self.assertEqual(self.writes(), [("/requests", scenario.proposal()), ("/executions", {"requestId": ID})])
        self.assertIn("Not evaluated", " ".join(self.messages))

    def test_pending_approval_poll_then_execute(self):
        scenario = SCENARIOS[3]
        pending = response(scenario, "HUMAN_APPROVAL", "PENDING")
        self.setup_agent(pending, pending | {"status": "APPROVED"}, executed("SANDBOX_OUTBOX_SEND"))
        self.assertTrue(self.agent.run(scenario))
        self.assertEqual([call[0] for call in self.transport.calls], ["POST", "GET", "POST"])
        self.assertIn("Approval Center", " ".join(self.messages))

    def test_rejection_and_expiry_stop_following_after_poll(self):
        scenario = SCENARIOS[4]
        pending = response(scenario, "HUMAN_APPROVAL", "PENDING")
        for state in ("REJECTED", "EXPIRED"):
            self.setup_agent(pending, pending | {"status": state})
            self.assertTrue(self.agent.run(scenario))
            self.assertEqual(self.writes(), [("/requests", scenario.proposal())])

    def test_mandatory_block_never_executes(self):
        scenario = SCENARIOS[5]
        self.setup_agent(response(scenario, "BLOCK", "BLOCKED"))
        self.assertTrue(self.agent.run(scenario))
        self.assertEqual(len(self.writes()), 1)

    def test_poll_timeout_and_resume_preserve_id_without_resubmission(self):
        scenario = SCENARIOS[3]
        pending = response(scenario, "HUMAN_APPROVAL", "PENDING")
        self.setup_agent(pending, pending, pending, pending | {"status": "APPROVED"}, executed("SANDBOX_OUTBOX_SEND"))
        self.assertFalse(self.agent.run(scenario))
        self.assertEqual(self.seconds, 3)
        self.assertIn("Approval may still be pending", " ".join(self.messages))
        self.assertTrue(self.agent.resume(ID))
        self.assertEqual([path for path, _ in self.writes()], ["/requests", "/executions"])

    def test_malformed_or_changed_responses_never_authorize_writes(self):
        scenario = SCENARIOS[3]
        pending = response(scenario, "HUMAN_APPROVAL", "PENDING")
        for changed in [pending | {"riskScore": True}, pending | {"status": "ALLOWED"},
                        pending | {"agentId": "malformed"}, pending | {"action": ["unknown"]}]:
            self.setup_agent(changed)
            self.assertFalse(self.agent.run(scenario))
            self.assertEqual(len(self.writes()), 1)
        self.setup_agent(pending, pending | {"status": "APPROVED", "agentId": ID})
        self.assertFalse(self.agent.run(scenario))
        self.assertEqual(len(self.writes()), 1)

    def test_uncertain_execution_and_conflict_reconcile_without_replay(self):
        scenario = SCENARIOS[0]
        allowed = response(scenario, "ALLOW", "ALLOWED")
        for error in (TransportError("Timed out"), HttpError(409), HttpError(410), HttpError(500),
                      executed() | {"requestId": AGENT_ID}):
            self.setup_agent(allowed, error, allowed | {"status": "EXECUTING"})
            self.assertFalse(self.agent.run(scenario))
            self.assertEqual([c[0] for c in self.transport.calls], ["POST", "POST", "GET"])
        self.setup_agent(allowed, TransportError("Timed out"), allowed | {"status": "EXECUTED"})
        self.assertTrue(self.agent.run(scenario))
        self.assertEqual(len(self.writes()), 2)

    def test_failed_execution_and_terminal_resume_never_repeat(self):
        scenario = SCENARIOS[0]
        allowed = response(scenario, "ALLOW", "ALLOWED")
        failed = {k: v for k, v in executed().items() if k != "result"} | {
            "status": "FAILED", "error": {"code": "SANDBOX_TOOL_ERROR", "message": KEY, "retryable": False}}
        self.setup_agent(allowed, failed, allowed | {"status": "FAILED"})
        self.assertFalse(self.agent.run(scenario))
        self.assertFalse(self.agent.resume(ID))
        self.assertEqual(len(self.writes()), 2)
        self.assertNotIn(KEY, " ".join(self.messages))

    def test_disabled_or_revoked_execution_is_checked_once(self):
        allowed = response(SCENARIOS[0], "ALLOW", "ALLOWED")
        self.setup_agent(allowed, HttpError(403), allowed, allowed)
        self.assertFalse(self.agent.run(SCENARIOS[0]))
        self.assertFalse(self.agent.resume(ID))
        self.assertEqual(len(self.writes()), 2)

    def test_approval_deadline_does_not_trigger_a_write_or_invent_expiry(self):
        approved = response(SCENARIOS[3], "HUMAN_APPROVAL", "APPROVED")
        self.setup_agent(approved, approved)
        self.agent.utcnow = lambda: datetime(2026, 12, 10, 12, 15, tzinfo=timezone.utc)
        self.assertFalse(self.agent.resume(ID))
        self.assertEqual(self.writes(), [])
        self.assertNotIn("EXPIRED", " ".join(self.messages))

    def test_poll_interruption_preserves_original_id_and_sends_no_execution(self):
        scenario = SCENARIOS[3]
        self.setup_agent(response(scenario, "HUMAN_APPROVAL", "PENDING"))

        def interrupt(_seconds):
            raise KeyboardInterrupt

        self.agent.wait = interrupt
        with self.assertRaises(KeyboardInterrupt):
            self.agent.run(scenario)
        self.assertEqual(len(self.writes()), 1)
        self.assertIn(ID, " ".join(self.messages))

    def test_unknown_proposal_outcome_and_redacted_output(self):
        self.setup_agent(TransportError("Unavailable"))
        self.assertFalse(self.agent.run(SCENARIOS[0]))
        self.assertIn("outcome is unknown", " ".join(self.messages))
        self.assertEqual(len(self.writes()), 1)
        self.setup_agent(response(SCENARIOS[5], "BLOCK", "BLOCKED", explanation="Echo " + KEY + "\x1b"))
        self.assertTrue(self.agent.run(SCENARIOS[5]))
        self.assertNotIn(KEY, " ".join(self.messages))

    def test_list_requires_no_credentials(self):
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertEqual(main(["list"]), 0)
        self.assertEqual(len(output.getvalue().splitlines()), 6)
