package com.agentshield.agents;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import java.util.UUID;
public interface AgentRepository extends JpaRepository<AgentAccount, UUID>, JpaSpecificationExecutor<AgentAccount> { }
