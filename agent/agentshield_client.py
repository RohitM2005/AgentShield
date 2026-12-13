"""Contracted agent operations. All writes are single attempts."""

from contract import request_id, validate_execution, validate_proposal, validate_request
from transport import ProtocolError


class GovernanceClient:
    def __init__(self, transport):
        self._transport = transport

    def propose(self, payload):
        validate_proposal(payload)
        request = validate_request(self._transport.send("POST", "/requests", 201, payload))
        initial = {"ALLOW": "ALLOWED", "BLOCK": "BLOCKED", "HUMAN_APPROVAL": "PENDING"}
        if (request["action"] != payload["action"] or request["resource"] != payload["resource"]
                or request["status"] != initial[request["decision"]]):
            raise ProtocolError("The proposal response did not match the submitted action and initial state.")
        return request

    def status(self, identifier, timeout=None):
        identifier = request_id(identifier)
        response = self._transport.send("GET", f"/requests/{identifier}/status", 200, timeout=timeout)
        return validate_status_response(response, identifier)

    def execute(self, request):
        validate_request(request)
        if request["status"] not in {"ALLOWED", "APPROVED"}:
            raise ProtocolError("An eligible gateway state is required for execution.")
        payload = {"requestId": request_id(request["id"])}
        return validate_execution(self._transport.send("POST", "/executions", 200, payload), request)


def validate_status_response(response, identifier):
    record = validate_request(response)
    if request_id(record["id"]) != identifier:
        raise ProtocolError("The status response did not match the original request.")
    return record
