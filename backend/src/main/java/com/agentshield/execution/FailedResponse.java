package com.agentshield.execution;
import java.time.Instant;
import java.util.UUID;
public record FailedResponse(UUID executionId, UUID requestId, String status, Instant executedAt, ExecutionError error) { }
