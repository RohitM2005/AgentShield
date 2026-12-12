package com.agentshield.execution;
import java.time.Instant;
import java.util.UUID;
public record ExecutedResponse(UUID executionId, UUID requestId, String status, Instant executedAt, ExecutionResult result) { }
