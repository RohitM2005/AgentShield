package com.agentshield.controlledfiles;

import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ExecuteFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupReply;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptLookupFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.WorkerReadyFrame;

import java.util.Optional;
import java.util.UUID;

public interface ControlledFileWorkerClient {
    boolean isEnabled();

    Optional<WorkerReadyFrame> startNewWorker();

    Optional<WorkerReadyFrame> activeWorkerReady();

    boolean isAlive(UUID sandboxInstanceId);

    Optional<ReceiptFrame> dispatchExecute(ExecuteFrame frame);

    Optional<LookupReply> lookupReceipt(ReceiptLookupFrame frame);

    void stopWorker(UUID sandboxInstanceId);
}
