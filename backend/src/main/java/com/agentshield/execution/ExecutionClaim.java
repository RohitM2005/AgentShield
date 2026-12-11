package com.agentshield.execution;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.UUID;
public record ExecutionClaim(UUID executionId, UUID requestId, UUID agentId, String action, String resource, JsonNode params) { }
