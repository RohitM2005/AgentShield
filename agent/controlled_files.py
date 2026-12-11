"""Standalone Windows demo: approve a specific synthetic file operation before execution."""

from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
import re
import secrets
from threading import Lock
from time import monotonic
from typing import Callable
from uuid import uuid4

from _controlled_files_windows import SyntheticFile, private_directory


FIXTURES = {
    "report": (b"Synthetic report: draft.\n", b"Synthetic report: reviewed.\n"),
    "archive": (b"Synthetic archive: draft.\n", b"Synthetic archive: reviewed.\n"),
}
ACTIONS = frozenset({"READ", "UPDATE", "DELETE"})
APPROVAL_WINDOW = 60
MAX_OUTSTANDING = 64


class FileAuthorizationError(PermissionError):
    """Authorization is missing, invalid, expired, consumed, or stale."""


@dataclass(frozen=True)
class FileRequest:
    request_id: str
    action: str
    fixture: str
    revision: int


@dataclass(frozen=True)
class FileResult:
    action: str
    fixture: str
    contents: bytes | None = None


@dataclass(frozen=True)
class FileExecutor:
    propose: Callable[[str, str], FileRequest]
    execute: Callable[[str], FileResult]


@contextmanager
def _open_fixtures():
    """Open only the fixed synthetic fixtures and retain their Windows handles."""
    with private_directory() as path, ExitStack() as resources:
        files = {}
        for fixture, (initial, _) in FIXTURES.items():
            file = SyntheticFile(path / f"{fixture}.txt", initial)
            resources.callback(file.close)
            files[fixture] = file
        yield files


@contextmanager
def open_sandbox():
    """Yield the standalone executor and its separate reviewer callable."""
    with _open_fixtures() as files:
        mutex = Lock()
        pending = {}
        grants = {}
        revisions = dict.fromkeys(files, 0)
        active = True

        def prune(now):
            for entries in (pending, grants):
                for key in [key for key, (_, expiry) in entries.items() if expiry <= now]:
                    del entries[key]

        def propose(action, fixture):
            if (type(action) is not str or action not in ACTIONS
                    or type(fixture) is not str or fixture not in files):
                raise ValueError("Use an allowed operation and an exact synthetic fixture ID.")
            with mutex:
                now = monotonic()
                prune(now)
                if not active or files[fixture].fd is None:
                    raise FileAuthorizationError("Synthetic fixture is unavailable.")
                if len(pending) + len(grants) >= MAX_OUTSTANDING:
                    raise FileAuthorizationError("Too many outstanding file requests.")
                request = FileRequest(uuid4().hex, action, fixture, revisions[fixture])
                pending[request.request_id] = (request, now + APPROVAL_WINDOW)
                return request

        def approve(request):
            # The reviewer receives the immutable proposal, including what it authorizes.
            with mutex:
                prune(monotonic())
                if (not active or type(request) is not FileRequest or type(request.request_id) is not str
                        or type(request.action) is not str or type(request.fixture) is not str
                        or type(request.revision) is not int):
                    raise FileAuthorizationError("Unknown file proposal.")
                original = pending.get(request.request_id)
                if original is None or original[0] != request or revisions[request.fixture] != request.revision:
                    raise FileAuthorizationError("Unknown, expired or stale file proposal.")
                del pending[request.request_id]
                ticket = secrets.token_urlsafe(32)
                grants[ticket] = original  # Approval never extends proposal expiry.
                return ticket

        def execute(ticket):
            if type(ticket) is not str or not re.fullmatch(r"[A-Za-z0-9_-]{43}", ticket):
                raise FileAuthorizationError("A single-use approval ticket is required.")
            with mutex:
                prune(monotonic())
                approval = grants.pop(ticket, None)
                if not active or approval is None:
                    raise FileAuthorizationError("Approval is invalid, expired or consumed.")
                request, _ = approval
                if revisions[request.fixture] != request.revision:
                    raise FileAuthorizationError("Approved fixture revision has changed.")
                file = files[request.fixture]
                if request.action == "READ":
                    return FileResult(request.action, request.fixture, file.read())
                revisions[request.fixture] += 1  # Invalidate other approvals before any write attempt.
                file.read()  # Verify the current synthetic contents before permitting a mutation.
                if request.action == "UPDATE":
                    file.update(FIXTURES[request.fixture][1])
                else:
                    file.delete()
                return FileResult(request.action, request.fixture)

        try:
            yield FileExecutor(propose, execute), approve
        finally:
            with mutex:
                active = False
                pending.clear()
                grants.clear()
