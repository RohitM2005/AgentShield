"""Protocol v1 against the actual Windows worker, without a backend."""

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from queue import Queue
import subprocess
import sys
import tempfile
from threading import Thread
import unittest
from unittest.mock import Mock
from uuid import uuid4

from controlled_file_protocol import proposal_hash
from controlled_file_worker import MAX_FRAME_BYTES, PipeWorker


AGENT = Path(__file__).resolve().parents[1]


def claim(sandbox, operation, fixture, revision, *, expired=False):
    request, agent = str(uuid4()), str(uuid4())
    expiry = datetime.now(timezone.utc) + timedelta(seconds=-10 if expired else 60)
    return {"type": "execute", "protocolVersion": 1, "executionId": str(uuid4()),
            "requestId": request, "agentId": agent, "sandboxInstanceId": sandbox,
            "operation": operation, "fixtureId": fixture, "expectedRevision": revision,
            "expiresAt": expiry.isoformat().replace("+00:00", "Z"),
            "approvedProposalHash": proposal_hash(request, agent, sandbox, f"FILE_{operation}",
                                                  f"synthetic-file:{fixture}", fixture, revision)}


class WorkerTests(unittest.TestCase):
    def start(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        env = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR") if key in os.environ}
        process = subprocess.Popen([sys.executable, "-B", "-u", str(AGENT / "controlled_file_worker.py")],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   env=dict(env, TEMP=temp, TMP=temp))
        queue = Queue()

        def capture():
            for line in process.stdout:
                queue.put(line)
            queue.put(None)

        reader = Thread(target=capture, daemon=True)
        reader.start()

        def cleanup():
            try:
                process.stdin.close()
                process.wait(timeout=5)
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait(timeout=5)
                reader.join(timeout=3)
                process.stdout.close()
                process.stderr.close()
            self.assertFalse(list(Path(temp).iterdir()))

        self.addCleanup(cleanup)
        ready = json.loads(queue.get(timeout=5))
        self.assertEqual(set(ready), {"type", "protocolVersion", "workerInstanceId", "sandboxInstanceId", "fixtures"})
        self.assertEqual(ready["fixtures"], {fixture: {"present": True, "revision": 0}
                                            for fixture in ("report", "archive")})
        return process, queue, ready["sandboxInstanceId"]

    def test_real_pipe_revisions_receipts_replay_and_lookup(self):
        process, queue, sandbox = self.start()

        def exchange(frame):
            process.stdin.write(json.dumps(frame).encode() + b"\n")
            process.stdin.flush()
            return json.loads(queue.get(timeout=5))

        read = exchange(claim(sandbox, "READ", "report", 0))
        self.assertEqual((read["outcome"], read["beforeRevision"], read["afterRevision"]), ("APPLIED", 0, 0))
        update = claim(sandbox, "UPDATE", "report", 0)
        receipt = exchange(update)
        self.assertEqual((receipt["outcome"], receipt["afterRevision"]), ("APPLIED", 1))
        self.assertEqual(exchange(update), receipt)
        lookup = {"type": "receipt_lookup", "protocolVersion": 1, "executionId": update["executionId"],
                  "sandboxInstanceId": sandbox}
        self.assertEqual(exchange(lookup), receipt)
        self.assertEqual(exchange({**lookup, "sandboxInstanceId": str(uuid4())})["status"], "UNKNOWN")
        stale = exchange(claim(sandbox, "DELETE", "report", 0))
        self.assertEqual((stale["outcome"], stale["beforeRevision"]), ("NOT_APPLIED", None))
        expired = exchange(claim(sandbox, "DELETE", "report", 1, expired=True))
        self.assertEqual(expired["reasonCode"], "CLAIM_EXPIRED")
        delete = exchange(claim(sandbox, "DELETE", "report", 1))
        self.assertEqual((delete["outcome"], delete["afterRevision"]), ("APPLIED", 2))
        self.assertEqual(exchange(claim(sandbox, "READ", "report", 2))["reasonCode"], "FIXTURE_ABSENT")
        self.assertNotIn("contents", receipt)

    def test_invalid_frames_and_claim_substitution_fail_closed(self):
        for variant in ("unknown_field", "oversized", "duplicate_key", "hash", "sandbox", "changed_claim"):
            with self.subTest(variant=variant):
                process, queue, sandbox = self.start()
                frame = claim(sandbox, "READ", "report", 0)
                if variant == "changed_claim":
                    process.stdin.write(json.dumps(frame).encode() + b"\n")
                    process.stdin.flush()
                    self.assertEqual(json.loads(queue.get(timeout=5))["outcome"], "APPLIED")
                    frame["expiresAt"] = "2099-01-01T00:00:00Z"
                elif variant == "unknown_field":
                    frame["path"] = "synthetic-outside"
                elif variant == "hash":
                    frame["operation"] = "DELETE"
                elif variant == "sandbox":
                    frame = claim(str(uuid4()), "DELETE", "report", 0)
                encoded = json.dumps(frame).encode() + b"\n"
                if variant == "oversized":
                    encoded = b" " * MAX_FRAME_BYTES + b"\n"
                elif variant == "duplicate_key":
                    encoded = b'{"type":"execute",' + encoded[1:]
                process.stdin.write(encoded)
                process.stdin.flush()
                self.assertIsNone(queue.get(timeout=5))
                self.assertEqual(process.wait(timeout=5), 1)

    def test_uncertain_mutation_is_retained_and_never_replayed(self):
        file = Mock(fd=1)
        file.update.side_effect = OSError("Synthetic write failure.")
        worker = PipeWorker({"archive": file})
        frame = claim(worker.sandbox_id, "UPDATE", "archive", 0)
        receipt = worker.handle(frame)
        self.assertEqual((receipt["outcome"], receipt["afterRevision"]), ("UNCERTAIN", None))
        self.assertEqual(worker.handle(frame), receipt)
        self.assertEqual(worker.handle(claim(worker.sandbox_id, "DELETE", "archive", 0))["outcome"], "UNCERTAIN")
        file.update.assert_called_once()
        file.delete.assert_not_called()
