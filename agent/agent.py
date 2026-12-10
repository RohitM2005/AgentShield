"""Handle an agent request lifecycle without retrying writes."""

from datetime import datetime, timezone
from time import monotonic, sleep

from contract import date
from transport import AgentError, HttpError, ProtocolError


SUCCESS_WITHOUT_EXECUTION = {"BLOCKED", "REJECTED", "EXPIRED", "EXECUTED"}
ELIGIBLE = {"ALLOWED", "APPROVED"}
IMMUTABLE_FIELDS = ("id", "agentId", "action", "resource", "decision", "createdAt", "expiresAt", "riskScore")


class Agent:
    def __init__(self, client, config, emit=print, clock=monotonic, wait=sleep, utcnow=None):
        self.client = client
        self.config = config
        self.emit = emit
        self.clock = clock
        self.wait = wait
        self.utcnow = utcnow or (lambda: datetime.now(timezone.utc))
        self.attempted = set()

    def _show(self, request):
        score = request["riskScore"]
        explanation = request["explanation"].replace(self.config.api_key, "[redacted]")
        explanation = "".join(char if char.isprintable() else " " for char in explanation)[:400]
        self.emit(f"{request['action']} / {request['resource']} | Request {request['id']}")
        self.emit(f"Risk: {'Not evaluated' if score is None else score} | "
                  f"Decision: {request['decision']} | State: {request['status']}")
        if explanation:
            self.emit("Gateway explanation: " + explanation)
        if request["expiresAt"]:
            self.emit("Gateway approval deadline: " + request["expiresAt"])

    def _status(self, request, timeout=None):
        latest = self.client.status(request["id"], timeout=timeout)
        if any(latest[field] != request[field] for field in IMMUTABLE_FIELDS):
            raise ProtocolError("The status response changed immutable request fields.")
        return latest

    def show_status(self, identifier):
        self._show(self.client.status(identifier))

    def run(self, scenario):
        self.emit(f"Submitting {scenario.action} / {scenario.resource}")
        try:
            request = self.client.propose(scenario.proposal())
        except KeyboardInterrupt:
            self.emit("Submission was interrupted. Check Action Requests before submitting again.")
            raise
        except AgentError as error:
            self.emit(str(error))
            if not isinstance(error, HttpError) or error.status not in {400, 401, 403, 404, 409, 410}:
                self.emit("Submission outcome is unknown. Check Action Requests before submitting again.")
            return False
        if request["decision"] != scenario.expected_decision:
            self.emit("The fixture expectation differs. Following the gateway's decision.")
        return self._handle(request)

    def resume(self, identifier):
        return self._handle(self.client.status(identifier))

    def _handle(self, request):
        self._show(request)
        if request["status"] == "PENDING":
            self.emit("Open the Approval Center. An authorized reviewer must decide this request.")
            if request["action"] == "DELETE_FILE":
                self.emit("Demonstration reviewer instruction: reject the archive deletion.")
            elif request["action"] == "SEND_BULK_EMAIL":
                self.emit("Demonstration reviewer instruction: review and approve the synthetic bulk email.")
            try:
                request = self._poll(request)
            except KeyboardInterrupt:
                self.emit("Polling stopped. Resume the same request ID when ready.")
                raise
            except AgentError as error:
                self.emit(str(error))
                self.emit("Polling stopped. Resume the same request ID when the gateway is available.")
                return False
            if request is None:
                return False
        if request["status"] not in ELIGIBLE:
            self.emit("Gateway lifecycle: " + request["status"])
            if request["status"] in {"EXECUTING", "FAILED"}:
                self.emit("No further execution attempt. Use status to inspect the original request.")
            return request["status"] in SUCCESS_WITHOUT_EXECUTION
        if request["expiresAt"] and self.utcnow() >= date(request["expiresAt"]):
            self.emit("The recorded approval deadline has elapsed locally. Checking gateway status.")
            try:
                self._show(self._status(request))
            except AgentError as error:
                self.emit(str(error))
            return False
        return self._execute_once(request)

    def _poll(self, request):
        deadline = self.clock() + self.config.poll_timeout
        while request["status"] == "PENDING":
            remaining = deadline - self.clock()
            if remaining <= 0:
                self.emit(f"Local wait ended. Approval may still be pending. Resume {request['id']}.")
                break
            self.wait(min(remaining, self.config.poll_interval))
            remaining = deadline - self.clock()
            if remaining > 0:
                request = self._status(request, timeout=remaining)
                self._show(request)
                if request["status"] == "APPROVED" and self.clock() >= deadline:
                    self.emit(f"Approval arrived after the local wait ended. Resume {request['id']}.")
                    return None
        return request

    def _execute_once(self, request):
        identifier = request["id"].lower()
        if identifier in self.attempted:
            self.emit("Execution was already attempted in this session. Check gateway status.")
            return False
        self.attempted.add(identifier)
        try:
            outcome = self.client.execute(request)
        except KeyboardInterrupt:
            self.emit(f"Execution was interrupted. Check status for {identifier} before taking further action.")
            raise
        except AgentError as error:
            self.emit(str(error))
            self.emit("Checking the original request. No automatic execution retry.")
            try:
                observed = self._status(request)
                self._show(observed)
                if observed["status"] == "EXECUTED":
                    self.emit("Gateway status confirms EXECUTED.")
                    return True
            except AgentError as status_error:
                self.emit("Could not confirm the current state. " + str(status_error))
            return False
        if outcome["status"] == "FAILED":
            self.emit("Execution outcome: FAILED. The gateway recorded a non-retryable synthetic failure.")
            return False
        self.emit("Execution outcome: EXECUTED. The gateway confirmed a synthetic effect.")
        return True
