package com.agentshield.execution;

import com.agentshield.agents.AgentPrincipal;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class ExecutionService {
    private final ExecutionClaimService claims;
    private final SandboxExecutionService sandbox;

    public ExecutionService(ExecutionClaimService claims,SandboxExecutionService sandbox) { this.claims=claims;this.sandbox=sandbox; }

    public Object execute(UUID requestId,AgentPrincipal agent) {
        ExecutionClaim claim=claims.claim(requestId,agent);
        return sandbox.complete(claim);
    }
}
