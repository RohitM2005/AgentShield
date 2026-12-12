package com.agentshield.dashboard;
public record DashboardStatsResponse(long totalRequests,long allowed,long blocked,long pending,long executed,RiskDistribution riskDistribution) { }
