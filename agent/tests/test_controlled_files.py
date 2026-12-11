import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
import secrets
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from controlled_files import FileAuthorizationError, open_sandbox


class ControlledFilesTests(unittest.TestCase):
    def test_approved_read_update_and_delete(self):
        with open_sandbox() as (executor, approve):
            def perform(action):
                return executor.execute(approve(executor.propose(action, "report")))

            self.assertEqual(perform("READ").contents, b"Synthetic report: draft.\n")
            self.assertEqual(perform("UPDATE").action, "UPDATE")
            self.assertEqual(perform("READ").contents, b"Synthetic report: reviewed.\n")
            self.assertEqual(perform("DELETE").action, "DELETE")
            with self.assertRaises(FileAuthorizationError):
                executor.propose("READ", "report")

    def test_no_unapproved_or_forged_execution(self):
        with open_sandbox() as (executor, approve):
            request = executor.propose("DELETE", "archive")
            for ticket in (request.request_id, secrets.token_urlsafe(32), None):
                with self.assertRaises(FileAuthorizationError):
                    executor.execute(ticket)
            for changed in (replace(request, action="UPDATE"), replace(request, fixture="report")):
                with self.assertRaises(FileAuthorizationError):
                    approve(changed)
            self.assertEqual(
                executor.execute(approve(executor.propose("READ", "archive"))).contents,
                b"Synthetic archive: draft.\n",
            )

    def test_paths_and_unlisted_operations_are_rejected(self):
        with open_sandbox() as (executor, _):
            for target in ("../report", "..\\archive", "C:\\report", "\\\\server\\report",
                           "report:stream", "report.txt", "REPORT", "report.", "archive\x00"):
                with self.subTest(target=target), self.assertRaises(ValueError):
                    executor.propose("READ", target)
            with self.assertRaises(ValueError):
                executor.propose("RUN", "report")

    def test_expiration_and_stale_revision(self):
        with patch("controlled_files.monotonic", return_value=0) as clock:
            with open_sandbox() as (executor, approve):
                expired = approve(executor.propose("DELETE", "report"))
                pending = executor.propose("READ", "report")
                clock.return_value = 60
                with self.assertRaises(FileAuthorizationError):
                    approve(pending)
                with self.assertRaises(FileAuthorizationError):
                    executor.execute(expired)
                old = approve(executor.propose("DELETE", "report"))
                executor.execute(approve(executor.propose("UPDATE", "report")))
                with self.assertRaises(FileAuthorizationError):
                    executor.execute(old)

    def test_ticket_is_single_use_even_with_concurrent_execution(self):
        with open_sandbox() as (executor, approve):
            request = executor.propose("DELETE", "archive")
            ticket = approve(request)
            with self.assertRaises(FileAuthorizationError):
                approve(request)

            def attempt():
                try:
                    return executor.execute(ticket).action
                except FileAuthorizationError:
                    return "denied"

            with ThreadPoolExecutor(max_workers=2) as threads:
                calls = [threads.submit(attempt) for _ in range(2)]
                self.assertCountEqual([call.result(timeout=5) for call in calls], ["DELETE", "denied"])
            with self.assertRaises(FileAuthorizationError):
                executor.execute(ticket)

    def test_tickets_are_sandbox_bound_and_close_invalidates_them(self):
        with open_sandbox() as (first, approve), open_sandbox() as (second, _):
            ticket = approve(first.propose("READ", "report"))
            with self.assertRaises(FileAuthorizationError):
                second.execute(ticket)
        with self.assertRaises(FileAuthorizationError):
            first.execute(ticket)

    def test_failed_execution_does_not_release_its_ticket(self):
        with open_sandbox() as (executor, approve):
            ticket = approve(executor.propose("UPDATE", "report"))
            with patch("controlled_files.SyntheticFile.update", side_effect=OSError("synthetic I/O failure")):
                with self.assertRaises(OSError):
                    executor.execute(ticket)
            with self.assertRaises(FileAuthorizationError):
                executor.execute(ticket)

    def test_private_files_are_removed_after_close(self):
        with tempfile.TemporaryDirectory() as parent:
            with patch("_controlled_files_windows.tempfile.gettempdir", return_value=parent):
                with open_sandbox() as (executor, approve):
                    root, = Path(parent).iterdir()
                    self.assertCountEqual([path.name for path in root.iterdir()], ["report.txt", "archive.txt"])
                    executor.execute(approve(executor.propose("DELETE", "archive")))
                    self.assertEqual([path.name for path in root.iterdir()], ["report.txt"])
                self.assertEqual(list(Path(parent).iterdir()), [])

    def test_junction_parent_is_rejected(self):
        with tempfile.TemporaryDirectory() as parent:
            target = Path(parent) / "synthetic-outside"
            target.mkdir()
            sentinel = target / "sentinel.txt"
            sentinel.write_text("Synthetic outside sentinel", encoding="utf-8")
            junction = Path(parent) / "junction"
            subprocess.run(
                ["cmd.exe", "/d", "/c", "mklink", "/J", "junction", "synthetic-outside"],
                cwd=parent, capture_output=True, check=True, timeout=8,
            )
            try:
                with patch("_controlled_files_windows.tempfile.gettempdir", return_value=str(junction)):
                    with self.assertRaises(OSError), open_sandbox():
                        self.fail("Junction was accepted.")
            finally:
                os.rmdir(junction)
            self.assertEqual(list(target.iterdir()), [sentinel])
            self.assertEqual(sentinel.read_text(encoding="utf-8"), "Synthetic outside sentinel")

    def test_symbolic_link_parent_is_rejected(self):
        with tempfile.TemporaryDirectory() as parent:
            target = Path(parent) / "synthetic-outside"
            target.mkdir()
            sentinel = target / "sentinel.txt"
            sentinel.write_text("Synthetic outside sentinel", encoding="utf-8")
            symlink = Path(parent) / "symbolic-link"
            try:
                os.symlink(target, symlink, target_is_directory=True)
            except OSError as error:
                if error.winerror != 1314:
                    raise
                self.skipTest("Windows did not grant unprivileged symbolic-link creation.")
            try:
                with patch("_controlled_files_windows.tempfile.gettempdir", return_value=str(symlink)):
                    with self.assertRaises(OSError), open_sandbox():
                        self.fail("Symbolic link was accepted.")
                self.assertEqual(sentinel.read_text(encoding="utf-8"), "Synthetic outside sentinel")
            finally:
                os.rmdir(symlink)
