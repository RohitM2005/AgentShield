"""Shared Protocol v1 validation for the fixed synthetic controlled-file catalog."""

from hashlib import sha256
import json
import re

from contract import UUID4, date


OPERATIONS = {f"FILE_{operation}": operation for operation in ("READ", "UPDATE", "DELETE")}
RESOURCES = {f"synthetic-file:{fixture}": fixture for fixture in ("report", "archive")}
MAX_REVISION = 2**31 - 1  # PostgreSQL INTEGER and Java int
HASH = re.compile(r"[0-9a-f]{64}")


def uuid(value):
    return type(value) is str and UUID4.fullmatch(value) is not None


def revision(value):
    return type(value) is int and 0 <= value <= MAX_REVISION


def digest(value):
    return type(value) is str and HASH.fullmatch(value) is not None


def timestamp(value):
    # Java Instant and PostgreSQL can return up to nine fractional digits.
    if type(value) is not str or not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z", value, re.ASCII
    ):
        raise ValueError("Expected a UTC timestamp.")
    return date(value)


def proposal_hash(request, agent, sandbox, action, resource, fixture, expected_revision):
    proposal = {"requestId": request.lower(), "agentId": agent.lower(),
                "sandboxInstanceId": sandbox.lower(), "action": action, "resourceId": resource,
                "fixtureId": fixture, "expectedRevision": expected_revision}
    # All names and allowed string values are ASCII. Revisions are 32-bit integers.
    canonical = json.dumps(proposal, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return sha256(canonical.encode("ascii")).hexdigest()
