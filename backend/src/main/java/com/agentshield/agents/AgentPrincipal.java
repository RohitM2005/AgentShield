package com.agentshield.agents;
import java.util.UUID;
public record AgentPrincipal(UUID id, String agentCode, String name, AgentStatus status) { }
