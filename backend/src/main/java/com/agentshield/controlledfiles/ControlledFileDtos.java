package com.agentshield.controlledfiles;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ControlledFileDtos {
    private ControlledFileDtos() {
    }

    public record ProposeControlledFileRequest(
            @NotBlank @Size(max = 16) String action,
            @NotBlank @Size(max = 64) String resourceId,
            @NotNull UUID sandboxInstanceId,
            @NotNull @Min(0) Integer expectedRevision,
            @NotBlank @Size(min = 3, max = 300) String reason
    ) {
    }

    public record ClaimControlledFileRequest(@NotNull UUID requestId) {
    }

    public record RetireSandboxRequest(@NotBlank @Size(min = 2, max = 500) String reason) {
    }

    public record FixtureStateResponse(
            String fixtureId,
            String resourceId,
            boolean present,
            int currentRevision,
            boolean reserved,
            UUID reservedExecutionId
    ) {
    }

    public record ControlledFileSandboxResponse(
            UUID sandboxInstanceId,
            String status,
            boolean workerConnected,
            List<FixtureStateResponse> fixtures
    ) {
    }

    public record ControlledFileExecutionResponse(
            UUID executionId,
            String status,
            String receiptOutcome,
            Integer beforeRevision,
            Integer afterRevision,
            String reasonCode,
            Instant claimExpiresAt,
            Instant claimedAt,
            Instant receiptCompletedAt,
            Instant reconciledAt
    ) {
    }

    public record ControlledFileRequestResponse(
            UUID id,
            UUID agentId,
            String agentCode,
            String agentName,
            UUID sandboxInstanceId,
            String action,
            String resourceId,
            String fixtureId,
            int expectedRevision,
            String reason,
            String decision,
            String status,
            String canonicalHash,
            String approvedRequestHash,
            String reviewComment,
            Instant createdAt,
            Instant decidedAt,
            Instant expiresAt,
            ControlledFileExecutionResponse execution
    ) {
    }

    public record ControlledFileRequestListResponse(
            List<ControlledFileRequestResponse> items,
            long total
    ) {
    }
}
