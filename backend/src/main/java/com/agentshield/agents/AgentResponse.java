package com.agentshield.agents;
import java.util.UUID;
public record AgentResponse(UUID id, String agentCode, String name, AgentStatus status) {
    public static AgentResponse from(AgentAccount agent) {
        return new AgentResponse(agent.getId(), agent.getAgentCode(), agent.getName(), agent.getStatus());
    }
}
