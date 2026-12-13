"""Verify the cloud readiness handler using only local HTTP and mocked dependencies."""

from http.client import HTTPConnection
from http.server import HTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest import TestCase
from unittest.mock import patch

import entrypoint


class ReadinessTest(TestCase):
    def test_health_stays_starting_until_spring_signals(self):
        settings = entrypoint.Settings(10000, "https://test.invalid", {}, {}, {})
        with TemporaryDirectory() as runtime:
            signal = Path(runtime) / "spring.ready"
            with HTTPServer(("127.0.0.1", 0), entrypoint.health_handler(settings, signal)) as server:
                worker = Thread(target=server.serve_forever, daemon=True)
                worker.start()
                try:
                    with patch.object(entrypoint, "http_ready", return_value=True) as api:
                        with patch.object(entrypoint, "socket") as sockets:
                            mcp = sockets.create_connection
                            self.assertEqual(self.health(server), (503, b"starting\n"))
                            api.assert_not_called()
                            mcp.assert_not_called()
                            signal.touch()
                            self.assertEqual(self.health(server), (200, b"ready\n"))
                            api.assert_called_once_with(entrypoint.API_PORT, "/api/policies", 401, "UNAUTHENTICATED")
                            mcp.assert_called_once_with(("127.0.0.1", entrypoint.MCP_PORT), timeout=0.7)
                            api.return_value = False
                            self.assertEqual(self.health(server), (503, b"starting\n"))
                            api.return_value = True
                            mcp.side_effect = ConnectionRefusedError()
                            self.assertEqual(self.health(server), (503, b"starting\n"))
                finally:
                    server.shutdown()
                    worker.join()

    @staticmethod
    def health(server):
        connection = HTTPConnection("127.0.0.1", server.server_port, timeout=2)
        try:
            connection.request("GET", "/healthz")
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()
