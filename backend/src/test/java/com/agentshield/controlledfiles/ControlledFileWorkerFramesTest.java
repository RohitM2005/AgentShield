package com.agentshield.controlledfiles;

import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ExecuteFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupReply;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptLookupFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.WorkerReadyFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ControlledFileWorkerProtocolException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ControlledFileWorkerFramesTest {

    @Test
    void parsesValidWorkerReadyAndRejectsUnknownFields() {
        UUID workerId = UUID.fromString("11111111-1111-4111-8111-111111111111");
        UUID sandboxId = UUID.fromString("22222222-2222-4222-8222-222222222222");
        String valid = """
                {"type":"worker_ready","protocolVersion":1,"workerInstanceId":"%s","sandboxInstanceId":"%s","fixtures":{"report":{"present":true,"revision":0},"archive":{"present":true,"revision":2}}}
                """.formatted(workerId, sandboxId).trim();

        WorkerReadyFrame frame = ControlledFileWorkerFrames.parseWorkerReady(valid);
        assertEquals(sandboxId, frame.sandboxInstanceId());
        assertEquals(0, frame.fixtures().get("report").revision());
        assertEquals(2, frame.fixtures().get("archive").revision());

        String withExtraField = """
                {"type":"worker_ready","protocolVersion":1,"workerInstanceId":"%s","sandboxInstanceId":"%s","extra":1,"fixtures":{"report":{"present":true,"revision":0},"archive":{"present":true,"revision":0}}}
                """.formatted(workerId, sandboxId).trim();
        assertThrows(ControlledFileWorkerProtocolException.class,
                () -> ControlledFileWorkerFrames.parseWorkerReady(withExtraField));
    }

    @Test
    void enforcesAppliedAndNotAppliedReceiptInvariants() {
        UUID execId = UUID.fromString("33333333-3333-4333-8333-333333333333");
        UUID reqId = UUID.fromString("44444444-4444-4444-8444-444444444444");
        UUID sandboxId = UUID.fromString("22222222-2222-4222-8222-222222222222");
        String hash = "a".repeat(64);

        ReceiptFrame validUpdate = new ReceiptFrame("receipt", 1, execId, reqId, hash, sandboxId,
                "UPDATE", "report", 0, 1, "APPLIED", Instant.parse("2026-12-12T00:15:00Z"), "OPERATION_APPLIED");
        ControlledFileWorkerFrames.verifyReceiptMatchesClaim(
                validUpdate, execId, reqId, hash, sandboxId, "UPDATE", "report", 0);

        ReceiptFrame badUpdateIncrement = new ReceiptFrame("receipt", 1, execId, reqId, hash, sandboxId,
                "UPDATE", "report", 0, 0, "APPLIED", Instant.parse("2026-12-12T00:15:00Z"), "OPERATION_APPLIED");
        assertThrows(ControlledFileWorkerProtocolException.class, () ->
                ControlledFileWorkerFrames.verifyReceiptMatchesClaim(
                        badUpdateIncrement, execId, reqId, hash, sandboxId, "UPDATE", "report", 0));

        ReceiptFrame badNotAppliedMutated = new ReceiptFrame("receipt", 1, execId, reqId, hash, sandboxId,
                "DELETE", "archive", 0, 1, "NOT_APPLIED", Instant.parse("2026-12-12T00:15:00Z"), "EXPIRED");
        assertThrows(ControlledFileWorkerProtocolException.class, () ->
                ControlledFileWorkerFrames.verifyReceiptMatchesClaim(
                        badNotAppliedMutated, execId, reqId, hash, sandboxId, "DELETE", "archive", 0));
    }

    @Test
    void communicatesOverPrivatePipesWithoutLeakingParentSecrets(@TempDir Path tempDir) throws Exception {
        Path fakeWorker = tempDir.resolve("test_pipe_worker.py");
        Files.writeString(fakeWorker, """
                import json, os, sys
                sandbox_id = "22222222-2222-4222-8222-222222222222"
                worker_id = "11111111-1111-4111-8111-111111111111"
                # Fail if sensitive backend env keys leak into child process.
                assert "DB_PASSWORD" not in os.environ
                assert "JWT_SECRET_BASE64" not in os.environ
                sys.stdout.write(json.dumps({
                    "type": "worker_ready",
                    "protocolVersion": 1,
                    "workerInstanceId": worker_id,
                    "sandboxInstanceId": sandbox_id,
                    "fixtures": {"report": {"present": True, "revision": 0}, "archive": {"present": True, "revision": 0}}
                }) + "\\n")
                sys.stdout.flush()
                receipts = {}
                for raw in sys.stdin:
                    msg = json.loads(raw)
                    if msg["type"] == "execute":
                        r = {
                            "type": "receipt",
                            "protocolVersion": 1,
                            "executionId": msg["executionId"],
                            "requestId": msg["requestId"],
                            "approvedProposalHash": msg["approvedProposalHash"],
                            "sandboxInstanceId": msg["sandboxInstanceId"],
                            "operation": msg["operation"],
                            "fixtureId": msg["fixtureId"],
                            "beforeRevision": msg["expectedRevision"],
                            "afterRevision": msg["expectedRevision"] + (0 if msg["operation"] == "READ" else 1),
                            "outcome": "APPLIED",
                            "completedAt": "2026-12-12T00:20:00Z",
                            "reasonCode": "OPERATION_APPLIED"
                        }
                        receipts[msg["executionId"]] = r
                        sys.stdout.write(json.dumps(r) + "\\n")
                        sys.stdout.flush()
                    elif msg["type"] == "receipt_lookup":
                        eid = msg["executionId"]
                        out = receipts.get(eid) or {
                            "type": "lookup_status",
                            "protocolVersion": 1,
                            "sandboxInstanceId": msg["sandboxInstanceId"],
                            "executionId": eid,
                            "status": "UNKNOWN"
                        }
                        sys.stdout.write(json.dumps(out) + "\\n")
                        sys.stdout.flush()
                """);

        ControlledFileProperties props = new ControlledFileProperties();
        props.setWorkerEnabled(true);
        props.setPythonExecutable("python");
        props.setWorkerScriptPath(fakeWorker.toString());
        props.setWorkerStartTimeoutMs(5000);
        props.setPipeIoTimeoutMs(5000);

        ProcessControlledFileWorkerClient client = new ProcessControlledFileWorkerClient(props);
        try {
            Optional<WorkerReadyFrame> ready = client.startNewWorker();
            assertTrue(ready.isPresent());
            UUID sandboxId = ready.get().sandboxInstanceId();
            assertTrue(client.isAlive(sandboxId));

            UUID execId = UUID.fromString("33333333-3333-4333-8333-333333333333");
            UUID reqId = UUID.fromString("44444444-4444-4444-8444-444444444444");
            UUID agentId = UUID.fromString("55555555-5555-4555-8555-555555555555");
            String hash = "b".repeat(64);
            Optional<ReceiptFrame> receipt = client.dispatchExecute(ExecuteFrame.of(
                    execId, reqId, agentId, hash, sandboxId, "UPDATE", "report", 0,
                    Instant.parse("2026-12-12T01:00:00Z")));
            assertTrue(receipt.isPresent());
            assertEquals("APPLIED", receipt.get().outcome());
            assertEquals(1, receipt.get().afterRevision());

            Optional<LookupReply> lookupKnown = client.lookupReceipt(ReceiptLookupFrame.of(sandboxId, execId));
            assertTrue(lookupKnown.isPresent());
            assertTrue(lookupKnown.get().isReceipt());

            UUID missingExec = UUID.fromString("99999999-9999-4999-8999-999999999999");
            Optional<LookupReply> lookupUnknown = client.lookupReceipt(ReceiptLookupFrame.of(sandboxId, missingExec));
            assertTrue(lookupUnknown.isPresent());
            assertNotNull(lookupUnknown.get().status());
            assertEquals("UNKNOWN", lookupUnknown.get().status().status());
        } finally {
            client.shutdown();
            assertFalse(client.activeWorkerReady().isPresent());
        }
    }
}
