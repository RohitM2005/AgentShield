"""Three synthetic tools. Governance and all effects remain at the gateway."""

import asyncio
from datetime import datetime, timezone

from contract import date, request_id
from mcp_security import AdmissionError, CallLimits, GatewayUnavailable
from tools import SCENARIOS
from transport import HttpError, ProtocolError


FIXTURES = {scenario.action: scenario for scenario in SCENARIOS}
TOOLS = {"run_synthetic_scenario", "request_status", "execute_authorized"}


def public_record(record):
    # GovernanceClient has already validated these enumerations, UUIDs and dates.
    return {"requestId": record["id"], **{field: record[field] for field in
            ("action", "decision", "status", "riskScore", "expiresAt")}}


class Workflow:
    def __init__(self, call, limits=None, seconds=10):
        self.call = call
        self.limits = limits or CallLimits()
        self.seconds = seconds

    async def invoke(self, tool, arguments):
        try:
            with self.limits.admit():
                deadline = asyncio.get_running_loop().time() + self.seconds
                if tool not in TOOLS or not isinstance(arguments, dict):
                    return {"error": "INVALID_ARGUMENTS"}
                if tool == "run_synthetic_scenario":
                    if arguments.keys() != {"scenario"} or not isinstance(arguments["scenario"], str):
                        return {"error": "INVALID_ARGUMENTS"}
                    fixture = FIXTURES.get(arguments["scenario"])
                    if fixture is None:
                        return {"error": "INVALID_ARGUMENTS"}
                    try:
                        record = await self.call("propose", fixture.proposal(), deadline)
                    except (HttpError, GatewayUnavailable) as error:
                        if isinstance(error, HttpError) and error.status in {400, 401, 403, 404, 409, 410}:
                            raise
                        return {"error": "PROPOSAL_OUTCOME_UNKNOWN",
                                "message": "Check Action Requests before any new proposal."}
                else:
                    if arguments.keys() != {"requestId"}:
                        return {"error": "INVALID_ARGUMENTS"}
                    identifier = request_id(arguments["requestId"])
                    record = await self.call("status", identifier, deadline)
                if tool == "request_status":
                    return public_record(record)
                if record["status"] not in {"ALLOWED", "APPROVED"}:
                    result = public_record(record)
                    if tool == "execute_authorized":
                        result["error"] = "NOT_ELIGIBLE"
                    return result
                if record["expiresAt"] and date(record["expiresAt"]) <= datetime.now(timezone.utc):
                    return {**public_record(record), "error": "DEADLINE_ELAPSED"}
                return await self._execute(record, deadline)
        except AdmissionError:
            return {"error": "CALL_LIMIT"}
        except ProtocolError:
            return {"error": "INVALID_ARGUMENTS"}
        except HttpError as error:
            return {"error": "GATEWAY_DENIED", "httpStatus": error.status}
        except (GatewayUnavailable, OSError):
            return {"error": "GATEWAY_UNAVAILABLE"}

    async def _execute(self, record, deadline):
        # Reserve a small part of the total call budget for a single status read.
        try:
            outcome = await self.call("execute", record, deadline - min(1, self.seconds / 4))
        except (GatewayUnavailable, HttpError) as error:
            if isinstance(error, HttpError) and error.status in {400, 401, 403, 404}:
                raise
            result = {"requestId": record["id"], "error": "EXECUTION_UNCONFIRMED",
                      "message": "Inspect the original request. Do not repeat execution."}
            try:
                observed = await self.call("status", record["id"], deadline)
                result.update(public_record(observed))
            except (GatewayUnavailable, HttpError, OSError):
                return result
            if isinstance(error, HttpError) and error.status in {409, 410}:
                result.update(error="GATEWAY_DENIED", httpStatus=error.status)
            elif observed["status"] in {"EXECUTED", "FAILED"}:
                result = {**public_record(observed), "reconciled": True}
                if observed["status"] == "FAILED":
                    result["error"] = "EXECUTION_FAILED"
            return result
        result = {**public_record(record), "status": outcome["status"], "executionId": outcome["executionId"]}
        if outcome["status"] == "EXECUTED":
            result.update(effectType=outcome["result"]["effectType"], simulated=True)
        else:
            result["error"] = "EXECUTION_FAILED"
        return result
