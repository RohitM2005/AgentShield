package com.agentshield.audit;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.UUID;
public record AuditEventResponse(UUID id, UUID requestId, String eventType, String actor, JsonNode details, Instant createdAt) { }
