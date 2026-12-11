package com.agentshield.agents;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "agents")
public class AgentAccount {
    @Id private UUID id;
    @Column(name = "agent_code", nullable = false, unique = true, length = 48) private String agentCode;
    @Column(nullable = false, length = 80) private String name;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private AgentStatus status;
    @Column(name = "api_key_hash", nullable = false, length = 64) private String apiKeyHash;
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false) private Instant createdAt;
    protected AgentAccount() { }
    public AgentAccount(UUID id, String agentCode, String name, AgentStatus status, String apiKeyHash) {
        this.id = id; this.agentCode = agentCode; this.name = name; this.status = status; this.apiKeyHash = apiKeyHash;
    }
    public UUID getId() { return id; }
    public String getAgentCode() { return agentCode; }
    public String getName() { return name; }
    public AgentStatus getStatus() { return status; }
    public String getApiKeyHash() { return apiKeyHash; }
    public void setStatus(AgentStatus status) { this.status = status; }
}
