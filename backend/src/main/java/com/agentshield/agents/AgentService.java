package com.agentshield.agents;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentService {
    private final AgentRepository agents;
    private final AgentKeyService keys;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AgentService(AgentRepository agents, AgentKeyService keys, JdbcTemplate jdbc, ObjectMapper mapper) {
        this.agents = agents; this.keys = keys; this.jdbc = jdbc; this.mapper = mapper;
    }

    @Transactional
    public CreateAgentResponse create(String name, UUID actorId) {
        String cleanName = name.trim();
        if (cleanName.length() < 2) throw new IllegalArgumentException("Agent name must contain at least two characters.");
        UUID id = UUID.randomUUID();
        String key = keys.generate();
        AgentAccount agent = agents.save(new AgentAccount(id, "AGENT-" + id, cleanName, AgentStatus.ACTIVE, keys.hash(key)));
        audit(actorId, "AGENT_REGISTERED", id, Map.of("agentId", id.toString(), "status", agent.getStatus().name()));
        return new CreateAgentResponse(id, agent.getAgentCode(), agent.getName(), agent.getStatus(), key);
    }

    @Transactional(readOnly = true)
    public AgentListResponse list(int page, int size, AgentStatus status, String search) {
        Specification<AgentAccount> spec = Specification.where(null);
        if (status != null) spec = spec.and((root, query, cb) -> cb.equal(root.get("status"), status));
        if (!search.isBlank()) {
            String pattern = "%" + search.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), pattern, '\\'),
                    cb.like(cb.lower(root.get("agentCode")), pattern, '\\')));
        }
        var result = agents.findAll(spec, PageRequest.of(page, size, Sort.by("agentCode").ascending()));
        return new AgentListResponse(result.getContent().stream().map(AgentResponse::from).toList(), result.getTotalElements());
    }

    @Transactional
    public AgentResponse updateStatus(UUID id, AgentStatus status, UUID actorId) {
        AgentAccount agent = agents.findById(id).orElseThrow(() -> new AgentNotFoundException(id));
        AgentStatus oldStatus = agent.getStatus();
        if (oldStatus != status) {
            agent.setStatus(status);
            audit(actorId, "AGENT_STATUS_CHANGED", id,
                    Map.of("agentId", id.toString(), "previousStatus", oldStatus.name(), "status", status.name()));
        }
        return AgentResponse.from(agent);
    }

    private void audit(UUID actorId, String eventType, UUID agentId, Map<String, String> details) {
        try {
            jdbc.update("INSERT INTO audit_events (id, actor_id, actor_type, event_type, entity_type, entity_id, details) " +
                            "VALUES (?, ?, 'USER', ?, 'AGENT', ?, ?::jsonb)",
                    UUID.randomUUID(), actorId, eventType, agentId, mapper.writeValueAsString(details));
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Could not record audit event.", exception);
        }
    }
}
