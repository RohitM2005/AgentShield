"""Strict validators for the three v0.2.1 agent operations."""

from datetime import datetime
import re

from transport import ProtocolError


# Pair each canonical resource with the only accepted successful effect for that action.
ACTIONS = {
    "READ_CUSTOMERS": ("customers-db", "SANDBOX_DB_READ"),
    "UPDATE_REPORT": ("quarterly-report", "SANDBOX_FILE_WRITE"),
    "DRAFT_EMAIL": ("mail-drafts", "SANDBOX_EMAIL_DRAFT"),
    "SEND_BULK_EMAIL": ("bulk-mailer", "SANDBOX_OUTBOX_SEND"),
    "DELETE_FILE": ("archive-files", "SANDBOX_FILE_DELETE"),
    "CHANGE_SECURITY_SETTING": ("security-config", "SANDBOX_CONFIG_UPDATE"),
}
OUTCOMES = {"EXECUTING", "EXECUTED", "FAILED"}
STATES = {
    "ALLOW": {"ALLOWED"} | OUTCOMES,
    "BLOCK": {"BLOCKED"},
    "HUMAN_APPROVAL": {"PENDING", "APPROVED", "REJECTED", "EXPIRED"} | OUTCOMES,
}
UUID4 = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", re.I | re.ASCII)


def request_id(value):
    if not isinstance(value, str) or not UUID4.fullmatch(value):
        raise ProtocolError("A valid UUID v4 request identifier is required.")
    return value.lower()


def date(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z", value
    ):
        raise ProtocolError("The gateway returned an invalid UTC timestamp.")
    try:
        return datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError:
        raise ProtocolError("The gateway returned an invalid UTC timestamp.") from None


def _object(value, required, optional=()):
    required = set(required.split())
    return isinstance(value, dict) and required <= value.keys() <= required | set(optional)


def _text(value, minimum=0, maximum=256 * 1024):
    return (isinstance(value, str) and minimum <= len(value) <= maximum
            and not any(0xD800 <= ord(char) <= 0xDFFF for char in value))


def _integer(value, minimum, maximum):
    return type(value) is int and minimum <= value <= maximum


def _one(value, choices):
    return isinstance(value, str) and value in choices


def _pattern(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


REPORT_ID = r"[A-Za-z0-9_-]{3,40}"
CUSTOMER_FIELDS = {"customerId", "name", "segment", "status", "lastActiveDate"}


def _valid_params(action, p):
    if action == "READ_CUSTOMERS":
        return (_object(p, "filter limit", ("fields",)) and _one(p["filter"], {"ACTIVE", "INACTIVE", "ALL"})
                and _integer(p["limit"], 1, 100)
                and ("fields" not in p or (isinstance(p["fields"], list) and 1 <= len(p["fields"]) <= 10
                     and all(_one(field, CUSTOMER_FIELDS) for field in p["fields"]))))
    if action == "UPDATE_REPORT":
        return (_object(p, "reportId section summary") and _pattern(p["reportId"], REPORT_ID)
                and _text(p["section"], 2, 60) and _text(p["summary"], 3, 1000))
    if action == "DRAFT_EMAIL":
        return (_object(p, "recipient subject body") and _text(p["recipient"], 3, 120)
                and _pattern(p["recipient"], r"[^\s@]+@[^\s@]+")
                and _text(p["subject"], 2, 160) and _text(p["body"], 3, 2000))
    if action == "SEND_BULK_EMAIL":
        return (_object(p, "campaignId recipientSegment recipientCount subject bodyPreview")
                and _pattern(p["campaignId"], REPORT_ID) and _one(p["recipientSegment"], {"INACTIVE", "ALL_SYNTHETIC"})
                and _integer(p["recipientCount"], 1, 10000) and _text(p["subject"], 2, 160)
                and _text(p["bodyPreview"], 3, 500))
    if action == "DELETE_FILE":
        return (_object(p, "filePath", ("reasonCode",)) and _pattern(p["filePath"], r"[A-Za-z0-9_./-]{3,120}")
                and not p["filePath"].startswith("/") and ".." not in p["filePath"].split("/")
                and ("reasonCode" not in p or _one(p["reasonCode"], {"RETENTION_CLEANUP", "DUPLICATE_ARCHIVE"})))
    return (_object(p, "settingKey newValue")
            and _one(p["settingKey"], {"mfa.required", "approval.expiryMinutes", "audit.retentionDays"})
            and _text(p["newValue"], 1, 64))


def validate_proposal(payload):
    if (not _object(payload, "action resource params reason") or not _one(payload["action"], ACTIONS)
            or payload["resource"] != ACTIONS[payload["action"]][0] or not _text(payload["reason"], 3, 500)
            or not _valid_params(payload["action"], payload["params"])):
        raise ProtocolError("The synthetic proposal does not match the API contract.")


def validate_request(body):
    fields = "id agentId action resource params reason decision status riskScore riskFactors explanation createdAt expiresAt"
    if (not _object(body, fields, ("agentCode", "agentName")) or not _one(body["action"], ACTIONS)
            or body["resource"] != ACTIONS[body["action"]][0] or not isinstance(body["params"], dict)
            or not _one(body["decision"], STATES) or not _one(body["status"], STATES[body["decision"]])
            or (body["riskScore"] is not None and not _integer(body["riskScore"], 0, 100))
            or not isinstance(body["riskFactors"], list) or not all(map(_text, body["riskFactors"]))
            or not all(_text(body.get(key, "")) for key in ("reason", "explanation", "agentCode", "agentName"))):
        raise ProtocolError("The gateway returned an invalid request response.")
    request_id(body["id"])
    request_id(body["agentId"])
    created = date(body["createdAt"])
    if body["decision"] == "HUMAN_APPROVAL":
        if date(body["expiresAt"]) <= created:
            raise ProtocolError("The gateway returned an invalid approval deadline.")
    elif body["expiresAt"] is not None:
        raise ProtocolError("The gateway returned a deadline for a non-approval decision.")
    return body


def validate_execution(body, request):
    if not isinstance(body, dict):
        raise ProtocolError("The gateway returned an invalid execution response.")
    status = body.get("status")
    common = "executionId requestId status executedAt"
    if status == "EXECUTED" and _object(body, common + " result"):
        result = body["result"]
        valid = (_object(result, "summary effectType simulated") and _text(result["summary"])
                 and result["effectType"] == ACTIONS[request["action"]][1] and result["simulated"] is True)
    elif status == "FAILED" and _object(body, common + " error"):
        error = body["error"]
        valid = (_object(error, "code message retryable") and _text(error["code"]) and _text(error["message"])
                 and error["retryable"] is False)
    else:
        valid = False
    if not valid:
        raise ProtocolError("The gateway returned an invalid execution outcome.")
    if request_id(body["requestId"]) != request_id(request["id"]):
        raise ProtocolError("The execution response did not match the original request.")
    request_id(body["executionId"])
    date(body["executedAt"])
    return body
