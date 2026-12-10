"""Opt-in real HTTP test. The reviewer below belongs to the test harness."""

from contextlib import contextmanager
from hashlib import sha256
import json
from pathlib import Path
from queue import Queue, Empty
import secrets
import subprocess
import sys
from threading import Thread
import unittest
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from agent import Agent
from agentshield_client import GovernanceClient
from config import Config
from tools import SCENARIOS
from transport import HttpTransport


@contextmanager
def mock_server(seed):
    script = Path(__file__).with_name("mock_gateway.mjs")
    process = subprocess.Popen(["node", str(script)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, text=True)
    try:
        process.stdin.write(json.dumps(seed))
        process.stdin.close()
        output = Queue()
        Thread(target=lambda: output.put(process.stdout.readline().strip()), daemon=True).start()
        try:
            url = output.get(timeout=15)
        except Empty:
            raise RuntimeError("Isolated mock did not start.") from None
        if not url.startswith("http://127.0.0.1:") or not url.endswith("/api"):
            raise RuntimeError("Isolated mock did not supply a loopback API URL.")
        yield url
    finally:
        if process.poll() is None:
            process.terminate()
        process.wait(timeout=10)
        process.stdout.close()


def human_request(url, path, token=None, payload=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(url + path, data, headers), timeout=5) as response:
        return json.load(response)


class IsolatedHTTPTest(unittest.TestCase):
    def test_all_six_scenarios_against_the_real_mock(self):
        key = secrets.token_urlsafe(32)
        env = {"MOCK_JWT_SECRET": secrets.token_hex(32), "MOCK_ADMIN_PASSWORD": secrets.token_urlsafe(24),
               "MOCK_APPROVER_PASSWORD": secrets.token_urlsafe(24)}
        with mock_server({"digest": sha256(key.encode()).hexdigest(), "env": env}) as url:
            admin = human_request(url, "/auth/login", payload={
                "email": "admin@agentshield.local", "password": env["MOCK_ADMIN_PASSWORD"]})["token"]
            reviewer = human_request(url, "/auth/login", payload={
                "email": "approver@agentshield.local", "password": env["MOCK_APPROVER_PASSWORD"]})["token"]
            config = Config("mock", url, key, 0.1, 5, 3)
            client = GovernanceClient(HttpTransport(config))
            reviewed = []

            def test_review(_seconds):
                for pending in human_request(url, "/requests/pending", reviewer)["items"]:
                    decision = {"SEND_BULK_EMAIL": "APPROVE", "DELETE_FILE": "REJECT"}[pending["action"]]
                    human_request(url, f"/approvals/{pending['id']}/decision", reviewer,
                                  {"decision": decision, "comment": "Synthetic isolated test review"})
                    reviewed.append((pending["action"], decision))

            output = []
            agent = Agent(client, config, emit=output.append, wait=test_review)
            for scenario in SCENARIOS:
                self.assertTrue(agent.run(scenario), scenario.name)
            self.assertEqual(reviewed, [("SEND_BULK_EMAIL", "APPROVE"), ("DELETE_FILE", "REJECT")])
            requests = human_request(url, "/requests", admin)["items"]
            self.assertEqual({request["action"]: request["status"] for request in requests}, {
                "READ_CUSTOMERS": "EXECUTED", "UPDATE_REPORT": "EXECUTED", "DRAFT_EMAIL": "EXECUTED",
                "SEND_BULK_EMAIL": "EXECUTED", "DELETE_FILE": "REJECTED", "CHANGE_SECURITY_SETTING": "BLOCKED",
            })
            stats = human_request(url, "/dashboard/stats", admin)
            self.assertEqual(stats, {"totalRequests": 6, "allowed": 3, "blocked": 1, "pending": 0, "executed": 4,
                                     "riskDistribution": {"low": 1, "medium": 2, "high": 2}})
            audit = human_request(url, "/audit?eventType=REQUEST_EXECUTED", admin)
            self.assertEqual(audit["total"], 4)
            self.assertEqual({event["requestId"] for event in audit["items"]},
                             {request["id"] for request in requests if request["status"] == "EXECUTED"})
            self.assertTrue(all(secret not in "\n".join(output) for secret in [key, admin, reviewer, *env.values()]))


if __name__ == "__main__":
    unittest.main()
