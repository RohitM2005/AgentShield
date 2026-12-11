package com.agentshield.execution;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.requests.RequestAccessDeniedException;
import com.agentshield.requests.RequestConflictException;
import com.agentshield.requests.RequestExpiredException;
import com.agentshield.requests.RequestNotFoundException;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class ExecutionClaimService {
    private record StoredRequest(UUID id, UUID agentId, String agentCode, String agentName, String agentStatus,
            String action, String resource, String paramsJson, String status, String decision,
            String canonicalHash, String approvedHash, UUID reviewerId, Instant expiresAt) { }

    private static final Map<String, String> RESOURCES = Map.of(
            "READ_CUSTOMERS", "customers-db", "UPDATE_REPORT", "quarterly-report", "DRAFT_EMAIL", "mail-drafts",
            "SEND_BULK_EMAIL", "bulk-mailer", "DELETE_FILE", "archive-files", "CHANGE_SECURITY_SETTING", "security-config");
    private static final Map<String, String> SENSITIVITIES = Map.of(
            "READ_CUSTOMERS", "CONFIDENTIAL", "UPDATE_REPORT", "INTERNAL", "DRAFT_EMAIL", "INTERNAL",
            "SEND_BULK_EMAIL", "CONFIDENTIAL", "DELETE_FILE", "RESTRICTED", "CHANGE_SECURITY_SETTING", "RESTRICTED");
    private static final Map<String, Integer> SENSITIVITY_LEVEL = Map.of("PUBLIC",0,"INTERNAL",1,"CONFIDENTIAL",2,"RESTRICTED",3);

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final CanonicalRequestHasher hasher;

    public ExecutionClaimService(JdbcTemplate jdbc, ObjectMapper mapper, Clock clock, CanonicalRequestHasher hasher) {
        this.jdbc=jdbc; this.mapper=mapper; this.clock=clock; this.hasher=hasher;
    }

    @Transactional(noRollbackFor = {RequestExpiredException.class, RequestConflictException.class, RequestAccessDeniedException.class})
    public ExecutionClaim claim(UUID requestId, AgentPrincipal caller) {
        StoredRequest request;
        try {
            request=jdbc.queryForObject("SELECT r.id,r.agent_id,a.agent_code,a.name AS agent_name,a.status AS agent_status,r.action,r.resource,r.params::text,r.status,r.decision,r.canonical_hash,r.approved_request_hash,r.reviewer_id,r.expires_at " +
                    "FROM governance_requests r JOIN agents a ON a.id=r.agent_id WHERE r.id=? FOR UPDATE OF r,a", this::map, requestId);
        } catch (EmptyResultDataAccessException ex) {
            throw new RequestNotFoundException(requestId);
        }
        if (!request.agentId().equals(caller.id())) {
            audit(caller.id(), "AGENT", "EXECUTION_DENIED", requestId, Map.of("reason", "OWNER_MISMATCH"));
            throw new RequestAccessDeniedException();
        }
        Instant now=clock.instant();
        if (!"ACTIVE".equals(request.agentStatus())) {
            audit(caller.id(), "AGENT", "EXECUTION_DENIED", requestId, Map.of("reason", "AGENT_DISABLED"));
            throw new RequestAccessDeniedException();
        }
        String canonicalResource=RESOURCES.get(request.action());
        String sensitivity=SENSITIVITIES.get(request.action());
        if (canonicalResource==null || !canonicalResource.equals(request.resource()) || sensitivity==null) {
            throw new IntegrityViolationException();
        }
        boolean permitted=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM agent_permissions WHERE agent_id=? AND action=? AND resource_id=?)", Boolean.class,
                request.agentId(), request.action(), request.resource()));
        if (!permitted) {
            audit(caller.id(), "AGENT", "EXECUTION_DENIED", requestId, Map.of("reason", "PERMISSION_REVOKED"));
            throw new RequestAccessDeniedException();
        }
        List<String> effects=jdbc.query("SELECT effect,min_sensitivity FROM policies WHERE enabled=TRUE AND action_type=?",
                (rs,row)-> SENSITIVITY_LEVEL.getOrDefault(rs.getString("min_sensitivity"),99) <= SENSITIVITY_LEVEL.get(sensitivity) ? rs.getString("effect") : null,
                request.action()).stream().filter(java.util.Objects::nonNull).toList();
        if ("CHANGE_SECURITY_SETTING".equals(request.action()) || effects.contains("BLOCK")
                || ("ALLOWED".equals(request.status()) && effects.contains("REQUIRE_APPROVAL"))) {
            audit(caller.id(), "AGENT", "EXECUTION_DENIED", requestId, Map.of("reason", "CURRENT_POLICY"));
            throw new RequestAccessDeniedException();
        }
        JsonNode params;
        try { params=mapper.readTree(request.paramsJson()); }
        catch (JsonProcessingException ex) { throw new IntegrityViolationException(); }
        String actualHash=hasher.hash(request.id(),request.agentId(),request.action(),request.resource(),params);
        if (request.canonicalHash()==null || !request.canonicalHash().equals(actualHash)) throw new IntegrityViolationException();

        if (("PENDING".equals(request.status()) || "APPROVED".equals(request.status()))
                && (request.expiresAt()==null || !request.expiresAt().isAfter(now))) {
            jdbc.update("UPDATE governance_requests SET status='EXPIRED' WHERE id=? AND status IN ('PENDING','APPROVED')", requestId);
            audit(null, "SYSTEM", "REQUEST_EXPIRED", requestId, Map.of("status","EXPIRED"));
            throw new RequestExpiredException();
        }
        if ("APPROVED".equals(request.status())) {
            if (request.reviewerId()==null || !actualHash.equals(request.approvedHash())) throw new IntegrityViolationException();
        } else if ("ALLOWED".equals(request.status())) {
            if (!"ALLOW".equals(request.decision())) throw new IntegrityViolationException();
        } else {
            throw new RequestConflictException();
        }

        UUID executionId=UUID.randomUUID();
        int changed=jdbc.update("UPDATE governance_requests SET status='EXECUTING' WHERE id=? AND status=?",requestId,request.status());
        if (changed!=1) throw new RequestConflictException();
        jdbc.update("INSERT INTO execution_records(id,request_id,agent_id,status,started_at) VALUES (?,?,?,'EXECUTING',?)",
                executionId,requestId,caller.id(),Timestamp.from(now));
        audit(caller.id(), "AGENT", "EXECUTION_CLAIMED", requestId,
                Map.of("executionId",executionId.toString(),"status","EXECUTING"));
        return new ExecutionClaim(executionId,requestId,caller.id(),request.action(),request.resource(),params);
    }

    private StoredRequest map(ResultSet rs,int row) throws SQLException {
        return new StoredRequest(rs.getObject("id",UUID.class),rs.getObject("agent_id",UUID.class),rs.getString("agent_code"),rs.getString("agent_name"),rs.getString("agent_status"),rs.getString("action"),rs.getString("resource"),rs.getString("params"),rs.getString("status"),rs.getString("decision"),rs.getString("canonical_hash"),rs.getString("approved_request_hash"),rs.getObject("reviewer_id",UUID.class),rs.getTimestamp("expires_at")==null?null:rs.getTimestamp("expires_at").toInstant());
    }

    private void audit(UUID actorId,String actorType,String event,UUID requestId,Map<String,String> details) {
        try {
            jdbc.update("INSERT INTO audit_events(id,actor_id,actor_type,event_type,entity_type,entity_id,details) VALUES (?,?,?,?, 'REQUEST', ?, ?::jsonb)",
                    UUID.randomUUID(),actorId,actorType,event,requestId,mapper.writeValueAsString(details));
        } catch (JsonProcessingException ex) { throw new IllegalStateException("Could not record audit event.",ex); }
    }
}
