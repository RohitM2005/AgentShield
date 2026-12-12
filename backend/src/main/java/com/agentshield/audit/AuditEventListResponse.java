package com.agentshield.audit;
import java.util.List;
public record AuditEventListResponse(List<AuditEventResponse> items,long total) { }
