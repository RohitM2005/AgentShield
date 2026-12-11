"""Local MCP access to Spring Boot's dedicated controlled-files API."""

import asyncio
from datetime import datetime, timezone

from controlled_file_protocol import OPERATIONS, RESOURCES, digest, proposal_hash, revision, timestamp, uuid
from transport import HttpError, ProtocolError


BASE = "/controlled-files"
STATUSES = {"PENDING", "APPROVED", "REJECTED", "EXPIRED", "EXECUTING", "EXECUTED", "FAILED"}
TOOLS = ("propose_controlled_file", "controlled_file_status", "execute_controlled_file")
IDENTITY = ("id", "agentId", "sandboxInstanceId", "action", "resourceId", "fixtureId", "expectedRevision")
ATTEMPTS = {"EXECUTING": {("EXECUTING", None), ("UNCERTAIN", "UNCERTAIN")},
            "EXECUTED": {("EXECUTED", "APPLIED")}, "FAILED": {("FAILED", "NOT_APPLIED")}}
REASON = "Request a controlled operation on an approved synthetic fixture."


def checked_request(data, identifier=None):
    if (not isinstance(data, dict) or not all(uuid(data.get(key)) for key in IDENTITY[:3])
            or (identifier is not None and data["id"].lower() != identifier)
            or type(data.get("action")) is not str or data["action"] not in OPERATIONS
            or type(data.get("resourceId")) is not str or data["resourceId"] not in RESOURCES
            or data.get("fixtureId") != RESOURCES[data["resourceId"]]
            or not revision(data.get("expectedRevision")) or data.get("decision") != "HUMAN_APPROVAL"
            or type(data.get("status")) is not str or data["status"] not in STATUSES
            or not digest(data.get("canonicalHash"))
            or data["canonicalHash"] != proposal_hash(*(data[key] for key in IDENTITY))):
        raise ProtocolError("Invalid controlled-file request response.")
    timestamp(data.get("expiresAt"))
    status = data["status"]
    if status in {"APPROVED", *ATTEMPTS} and data.get("approvedRequestHash") != data["canonicalHash"]:
        raise ProtocolError("Controlled-file approval does not match the proposal.")
    result = {key: data[key] for key in (*IDENTITY, "decision", "status", "expiresAt", "canonicalHash")}
    execution = data.get("execution")
    if status not in ATTEMPTS:
        if execution is not None:
            raise ProtocolError("Unclaimed controlled-file request contains an execution.")
        return result
    if not isinstance(execution, dict) or not uuid(execution.get("executionId")):
        raise ProtocolError("Missing controlled-file execution identity.")
    pair = (execution.get("status"), execution.get("receiptOutcome"))
    if pair not in tuple(ATTEMPTS[status]):
        raise ProtocolError("Invalid controlled-file execution outcome.")
    before, after = execution.get("beforeRevision"), execution.get("afterRevision")
    if any(value is not None and not revision(value) for value in (before, after)):
        raise ProtocolError("Invalid controlled-file receipt revisions.")
    expected = data["expectedRevision"]
    if status == "EXECUTED" and (before != expected or after != expected + (data["action"] != "FILE_READ")):
        raise ProtocolError("Applied receipt does not match the approved revision.")
    if status == "FAILED" and any(value is not None and value != expected for value in (before, after)):
        raise ProtocolError("No-effect receipt indicates a revision change.")
    result["execution"] = {"executionId": execution["executionId"], "status": pair[0],
                           "receiptOutcome": pair[1], "beforeRevision": before, "afterRevision": after}
    return result


class ControlledFileClient:
    def __init__(self, transport):
        self.transport = transport

    def propose(self, arguments):
        action, resource = arguments["action"], arguments["resourceId"]
        if action not in OPERATIONS or resource not in RESOURCES:
            raise ProtocolError("Unknown action or resource.")
        sandbox = self.transport.send("GET", BASE + "/sandbox", 200)
        if (not isinstance(sandbox, dict) or not uuid(sandbox.get("sandboxInstanceId"))
                or sandbox.get("status") != "ACTIVE" or sandbox.get("workerConnected") is not True
                or not isinstance(sandbox.get("fixtures"), list)):
            return {"error": "SANDBOX_UNAVAILABLE"}
        matches = [item for item in sandbox["fixtures"]
                   if isinstance(item, dict) and item.get("resourceId") == resource]
        if len(matches) != 1:
            raise ProtocolError("Missing or conflicting synthetic fixture.")
        fixture, = matches
        if (fixture.get("fixtureId") != RESOURCES[resource] or not revision(fixture.get("currentRevision"))
                or type(fixture.get("present")) is not bool or type(fixture.get("reserved")) is not bool):
            raise ProtocolError("Invalid synthetic fixture state.")
        if not fixture["present"] or fixture["reserved"]:
            return {"error": "FIXTURE_UNAVAILABLE"}
        payload = {"action": action, "resourceId": resource, "sandboxInstanceId": sandbox["sandboxInstanceId"],
                   "expectedRevision": fixture["currentRevision"], "reason": REASON}
        record = checked_request(self.transport.send("POST", BASE + "/requests", 201, payload))
        if record["status"] != "PENDING" or any(record[key] != payload[key] for key in payload if key != "reason"):
            raise ProtocolError("Proposal response did not match the submitted fixture.")
        return record

    def status(self, identifier):
        if not uuid(identifier):
            raise ProtocolError("Expected a UUID v4.")
        return checked_request(self.transport.send("GET", BASE + "/requests/" + identifier, 200), identifier)

    def claim(self, original):
        identifier = original["id"].lower()
        record = checked_request(self.transport.send("POST", BASE + "/executions/claim", 200,
                                                     {"requestId": identifier}), identifier)
        if record["status"] not in ATTEMPTS or any(
            record[key] != original[key] for key in (*IDENTITY, "canonicalHash", "expiresAt")
        ):
            raise ProtocolError("Claim response does not match the approved request.")
        return record


class ControlledFileWorkflow:
    def __init__(self, call, limits):
        self.call = call
        self.limits = limits
        self.claim_attempted = set()

    async def invoke(self, name, arguments):
        from mcp_security import AdmissionError, GatewayUnavailable

        if not isinstance(arguments, dict) or name not in TOOLS:
            return {"error": "INVALID_ARGUMENTS"}
        proposal = name == TOOLS[0]
        if proposal:
            if (arguments.keys() != {"action", "resourceId"} or type(arguments["action"]) is not str
                    or type(arguments["resourceId"]) is not str or arguments["action"] not in OPERATIONS
                    or arguments["resourceId"] not in RESOURCES):
                return {"error": "INVALID_ARGUMENTS"}
        elif arguments.keys() != {"requestId"} or not uuid(arguments["requestId"]):
            return {"error": "INVALID_ARGUMENTS"}
        identifier = None if proposal else arguments["requestId"].lower()
        writing = proposal
        try:
            with self.limits.admit():
                deadline = asyncio.get_running_loop().time() + 25
                if proposal:
                    return public_result(await self.call("file_propose", arguments, deadline))
                record = await self.call("file_status", identifier, deadline)
                if name == TOOLS[1]:
                    return public_result(record)
                if record["status"] != "APPROVED":
                    return {**public_result(record), "error": "NOT_ELIGIBLE"}
                if timestamp(record["expiresAt"]) <= datetime.now(timezone.utc):
                    return {**public_result(record), "error": "DEADLINE_ELAPSED"}
                if identifier in self.claim_attempted:
                    return {"requestId": identifier, "error": "CLAIM_ALREADY_ATTEMPTED"}
                if len(self.claim_attempted) >= 4096:
                    return {"error": "CLAIM_CAPACITY"}
                self.claim_attempted.add(identifier)
                writing = True
                outcome = public_result(await self.call("file_claim", record, deadline))
                if outcome.get("status") == "EXECUTING":
                    outcome["error"] = "EXECUTION_UNRESOLVED"
                return outcome
        except AdmissionError:
            return {"error": "CALL_LIMIT"}
        except HttpError as error:
            if not writing or error.status < 500:
                return {"error": "GATEWAY_DENIED", "httpStatus": error.status}
        except (GatewayUnavailable, OSError, ValueError, ProtocolError):
            if not writing:
                return {"error": "GATEWAY_UNAVAILABLE"}
        if proposal:
            return {"error": "PROPOSAL_OUTCOME_UNKNOWN", "message": "Check the Approval Center before submitting again."}
        return {"requestId": identifier, "error": "EXECUTION_UNRESOLVED",
                "message": "Check status or contact an administrator. Do not repeat execution."}


def public_result(record):
    # Do not expose approval hashes, actor IDs, backend messages or file contents.
    allowed = {"action", "resourceId", "fixtureId", "expectedRevision", "decision", "status", "expiresAt", "error",
               "execution"}
    result = {key: value for key, value in record.items() if key in allowed}
    if "id" in record:
        result["requestId"] = record["id"]
    return result
