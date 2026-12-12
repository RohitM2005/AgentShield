package com.agentshield.agents;
import jakarta.validation.constraints.NotNull;
public record UpdateAgentStatusRequest(@NotNull AgentStatus status) { }
