package com.agentshield.agents;
import java.util.UUID;
public record CreateAgentResponse(UUID id, String agentCode, String name, AgentStatus status, String apiKey) { }
