package com.agentshield.requests;
import java.util.List;
public record GovernanceRequestListResponse(List<GovernanceRequestResponse> items, long total) { }
