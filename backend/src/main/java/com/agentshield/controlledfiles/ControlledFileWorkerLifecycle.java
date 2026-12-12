package com.agentshield.controlledfiles;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
public class ControlledFileWorkerLifecycle {
    private static final Logger log = LoggerFactory.getLogger(ControlledFileWorkerLifecycle.class);
    private final ControlledFileWorkerClient workerClient;
    private final ControlledFileService service;

    public ControlledFileWorkerLifecycle(ControlledFileWorkerClient workerClient, ControlledFileService service) {
        this.workerClient = workerClient;
        this.service = service;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        if (!workerClient.isEnabled()) {
            return;
        }
        if (service.hasActiveSandboxWithReservation()) {
            log.warn("Existing active controlled-file sandbox holds an unresolved reservation; waiting for admin reconciliation or retirement before starting a new worker.");
            return;
        }
        workerClient.startNewWorker().ifPresent(service::registerWorkerReady);
    }
}
