package com.agentshield.agents;
import java.util.List;
public record PolicyListResponse(List<PolicyResponse> items, long total) { }
