"""Spring Boot child process. Protocol v1 over private inherited pipes only."""

from datetime import datetime, timezone
from hmac import compare_digest
import json
import sys
from uuid import uuid4

from controlled_file_protocol import MAX_REVISION, OPERATIONS, RESOURCES, digest, proposal_hash, revision, timestamp, uuid
from controlled_files import FIXTURES, _open_fixtures
from transport import ProtocolError, _invalid_number, _unique_object


MAX_FRAME_BYTES = 16384
MAX_CLAIMS = 4096
COMMON = {"type", "protocolVersion", "sandboxInstanceId", "executionId"}
EXECUTE = COMMON | {"requestId", "agentId", "approvedProposalHash", "operation", "fixtureId",
                    "expectedRevision", "expiresAt"}


def now_utc():
    return datetime.now(timezone.utc)


def frames(stream):
    while line := stream.readline(MAX_FRAME_BYTES + 1):
        if len(line) > MAX_FRAME_BYTES or not line.endswith(b"\n"):
            raise ValueError("Incomplete or oversized frame.")
        value = json.loads(line.decode("utf-8"), object_pairs_hook=_unique_object, parse_constant=_invalid_number)
        if not isinstance(value, dict):
            raise ValueError("Frame must be an object.")
        yield value


def send(stream, frame):
    stream.write(json.dumps(frame, separators=(",", ":")).encode("utf-8") + b"\n")
    stream.flush()


class PipeWorker:
    """Single input loop serializes every operation and owns the receipt cache."""

    def __init__(self, files, clock=now_utc):
        self.files = files
        self.clock = clock
        self.worker_id = str(uuid4())
        self.sandbox_id = str(uuid4())
        self.revisions = dict.fromkeys(files, 0)
        self.uncertain = set()
        self.claims = {}

    def ready(self):
        return {"type": "worker_ready", "protocolVersion": 1, "workerInstanceId": self.worker_id,
                "sandboxInstanceId": self.sandbox_id,
                "fixtures": {name: {"present": True, "revision": 0} for name in self.files}}

    def handle(self, frame):
        kind = frame.get("type")
        if (kind not in ("execute", "receipt_lookup") or frame.keys() != (EXECUTE if kind == "execute" else COMMON)
                or type(frame["protocolVersion"]) is not int or frame["protocolVersion"] != 1
                or not uuid(frame["executionId"]) or not uuid(frame["sandboxInstanceId"])):
            raise ValueError("Invalid version 1 frame.")
        identifier = frame["executionId"].lower()
        old = self.claims.get(identifier)
        if kind == "receipt_lookup":
            same_sandbox = frame["sandboxInstanceId"].lower() == self.sandbox_id
            if same_sandbox and old is not None and old[1] is not None:
                return old[1]
            return {**frame, "type": "lookup_status",
                    "status": "IN_PROGRESS" if same_sandbox and old is not None else "UNKNOWN"}
        expiry = self._validate_claim(frame)
        if old is not None:
            if old[0] != frame:
                raise ValueError("Execution ID is bound to a different claim.")
            if old[1] is not None:
                return old[1]
            return {"type": "lookup_status", "protocolVersion": 1, "sandboxInstanceId": self.sandbox_id,
                    "executionId": identifier, "status": "IN_PROGRESS"}
        if len(self.claims) >= MAX_CLAIMS:
            raise ValueError("Worker claim capacity exhausted.")
        self.claims[identifier] = (frame.copy(), None)
        result = self._apply(frame, expiry)
        self.claims[identifier] = (frame.copy(), result)
        return result

    def _validate_claim(self, frame):
        operation, fixture = frame["operation"], frame["fixtureId"]
        if (frame["sandboxInstanceId"].lower() != self.sandbox_id
                or not uuid(frame["requestId"]) or not uuid(frame["agentId"])
                or operation not in tuple(OPERATIONS.values()) or fixture not in tuple(FIXTURES)
                or not revision(frame["expectedRevision"]) or not digest(frame["approvedProposalHash"])):
            raise ValueError("Invalid controlled-file claim.")
        expiry = timestamp(frame["expiresAt"])
        expected = proposal_hash(frame["requestId"], frame["agentId"], self.sandbox_id, f"FILE_{operation}",
                                 f"synthetic-file:{fixture}", fixture, frame["expectedRevision"])
        if not compare_digest(frame["approvedProposalHash"], expected):
            raise ValueError("Proposal hash mismatch.")
        return expiry

    def _apply(self, frame, expiry):
        fixture, operation = frame["fixtureId"], frame["operation"]
        current = self.revisions[fixture]
        file = self.files[fixture]
        if fixture in self.uncertain:
            result = ("UNCERTAIN", None, None, "FIXTURE_UNCERTAIN")
        elif self.clock() >= expiry:
            result = ("NOT_APPLIED", None, None, "CLAIM_EXPIRED")
        elif current != frame["expectedRevision"]:
            # Backend v1 accepts null or the *claimed* revision for NOT_APPLIED.
            result = ("NOT_APPLIED", None, None, "REVISION_MISMATCH")
        elif file.fd is None:
            result = ("NOT_APPLIED", current, current, "FIXTURE_ABSENT")
        elif current == MAX_REVISION and operation != "READ":
            result = ("NOT_APPLIED", current, current, "REVISION_LIMIT")
        else:
            result = self._perform(file, fixture, operation, current, expiry)
        outcome, before, after, reason = result
        receipt = {key: frame[key] for key in ("protocolVersion", "executionId", "requestId", "approvedProposalHash",
                                               "sandboxInstanceId", "operation", "fixtureId")}
        return {**receipt, "type": "receipt", "beforeRevision": before, "afterRevision": after,
                "outcome": outcome, "completedAt": self.clock().isoformat().replace("+00:00", "Z"),
                "reasonCode": reason}

    def _perform(self, file, fixture, operation, before, expiry):
        try:
            file.read()
        except OSError:
            return "NOT_APPLIED", before, before, "FIXTURE_CHECK_FAILED"
        if operation == "READ":
            return "APPLIED", before, before, "OPERATION_APPLIED"
        if self.clock() >= expiry:
            return "NOT_APPLIED", before, before, "CLAIM_EXPIRED"
        try:
            if operation == "UPDATE":
                file.update(FIXTURES[fixture][1])
                file.read()
            else:
                file.delete()
        except OSError:
            self.uncertain.add(fixture)
            return "UNCERTAIN", before, None, "FILESYSTEM_OUTCOME_UNCERTAIN"
        self.revisions[fixture] = before + 1
        return "APPLIED", before, before + 1, "OPERATION_APPLIED"


def main():
    if len(sys.argv) != 1 or sys.stdin.isatty() or sys.stdout.isatty():
        return 1
    try:
        with _open_fixtures() as files:
            worker = PipeWorker(files)
            send(sys.stdout.buffer, worker.ready())
            for frame in frames(sys.stdin.buffer):
                send(sys.stdout.buffer, worker.handle(frame))
    except (OSError, ProtocolError, ValueError, RecursionError):
        print("Controlled-file worker stopped without a reliable reply.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
