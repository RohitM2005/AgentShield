package com.agentshield.requests;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
public record GovernanceRequestResponse(UUID id, UUID agentId, String agentCode, String agentName, String action,
        String resource, JsonNode params, String reason, String decision, String status, Integer riskScore,
        List<String> riskFactors, String explanation, Instant createdAt, Instant expiresAt) { }
