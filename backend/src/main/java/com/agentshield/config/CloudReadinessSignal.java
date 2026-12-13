package com.agentshield.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

@Component
@ConditionalOnProperty("agentshield.cloud.ready-file")
class CloudReadinessSignal {
    private final Path readyFile;

    CloudReadinessSignal(@Value("${agentshield.cloud.ready-file}") String readyFile) {
        this.readyFile = Path.of(readyFile);
    }

    @EventListener
    void acceptingTraffic(AvailabilityChangeEvent<ReadinessState> event) {
        if (event.getState() == ReadinessState.ACCEPTING_TRAFFIC) {
            // Boot publishes this after the transactional startup runners have returned.
            try {
                Files.createFile(readyFile);
            } catch (IOException exception) {
                throw new UncheckedIOException("Could not signal cloud startup completion.", exception);
            }
        }
    }
}
