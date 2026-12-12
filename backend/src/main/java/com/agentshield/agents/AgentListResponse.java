package com.agentshield.agents;
import java.util.List;
public record AgentListResponse(List<AgentResponse> items, long total) { }
