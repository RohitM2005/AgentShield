package com.agentshield.requests;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.execution.CanonicalRequestHasher;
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
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class RequestService {
    private record ActionSpec(String resource, int score, String sensitivity, Set<String> required, Set<String> optional) { }
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final CanonicalRequestHasher requestHasher;
    private static final Map<String, ActionSpec> SPECS = Map.of(
        "READ_CUSTOMERS", new ActionSpec("customers-db",65,"CONFIDENTIAL",Set.of("filter","limit"),Set.of("fields")),
        "UPDATE_REPORT", new ActionSpec("quarterly-report",35,"INTERNAL",Set.of("reportId","section","summary"),Set.of()),
        "DRAFT_EMAIL", new ActionSpec("mail-drafts",5,"INTERNAL",Set.of("recipient","subject","body"),Set.of()),
        "SEND_BULK_EMAIL", new ActionSpec("bulk-mailer",75,"CONFIDENTIAL",Set.of("campaignId","recipientSegment","recipientCount","subject","bodyPreview"),Set.of()),
        "DELETE_FILE", new ActionSpec("archive-files",90,"RESTRICTED",Set.of("filePath"),Set.of("reasonCode")),
        "CHANGE_SECURITY_SETTING", new ActionSpec("security-config",95,"RESTRICTED",Set.of("settingKey","newValue"),Set.of()));
    private static final Map<String,Integer> SENSITIVITY_LEVEL = Map.of("PUBLIC",0,"INTERNAL",1,"CONFIDENTIAL",2,"RESTRICTED",3);

    public RequestService(JdbcTemplate jdbc, ObjectMapper mapper, Clock clock, CanonicalRequestHasher requestHasher) {
        this.jdbc=jdbc; this.mapper=mapper; this.clock=clock; this.requestHasher=requestHasher;
    }

    @Transactional
    public GovernanceRequestResponse submit(SubmitActionRequest input, AgentPrincipal agent) {
        ActionSpec spec = SPECS.get(input.action());
        if (spec == null || !spec.resource().equals(input.resource())) throw new IllegalArgumentException("Unsupported action or resource.");
        validateParams(input.params(), spec);
        if (input.reason().trim().length() < 3) throw new IllegalArgumentException("Reason must contain at least three characters.");
        UUID id = UUID.randomUUID();
        Instant now = clock.instant();
        boolean permission = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM agent_permissions WHERE agent_id=? AND action=? AND resource_id=?)",
                Boolean.class, agent.id(), input.action(), input.resource());
        String decision;
        String status;
        Integer score = null;
        Instant expires = null;
        List<String> factors = new ArrayList<>();
        String explanation;
        if (agent.status() != com.agentshield.agents.AgentStatus.ACTIVE) {
            decision="BLOCK"; status="BLOCKED"; explanation="Agent is disabled.";
        } else if (!permission) {
            decision="BLOCK"; status="BLOCKED"; explanation="Agent has no permission for this action and resource.";
        } else {
            String policy = jdbc.query("SELECT effect FROM policies WHERE enabled=TRUE AND action_type=? " +
                            "AND CASE min_sensitivity WHEN 'PUBLIC' THEN 0 WHEN 'INTERNAL' THEN 1 WHEN 'CONFIDENTIAL' THEN 2 WHEN 'RESTRICTED' THEN 3 END <= ? " +
                            "ORDER BY CASE effect WHEN 'BLOCK' THEN 0 WHEN 'REQUIRE_APPROVAL' THEN 1 ELSE 2 END LIMIT 1",
                    rs -> rs.next() ? rs.getString(1) : null, input.action(), SENSITIVITY_LEVEL.get(spec.sensitivity()));
            if ("BLOCK".equals(policy)) {
                decision="BLOCK"; status="BLOCKED"; explanation="A mandatory BLOCK policy applies.";
            } else {
                score=spec.score();
                factors.add("Configured synthetic scenario score (" + score + ").");
                if ("REQUIRE_APPROVAL".equals(policy)) {
                    decision="HUMAN_APPROVAL"; status="PENDING"; expires=now.plus(15, ChronoUnit.MINUTES);
                    explanation="A policy requires human approval.";
                } else if (score < 30) {
                    decision="ALLOW"; status="ALLOWED";
                    explanation="Low risk and an explicit agent permission.";
                } else if (score < 70 && "ALLOW_WITH_LOG".equals(policy)) {
                    decision="ALLOW"; status="ALLOWED";
                    explanation="A policy allows this medium-risk request with audit logging.";
                } else {
                    decision="HUMAN_APPROVAL"; status="PENDING"; expires=now.plus(15, ChronoUnit.MINUTES);
                    explanation="The risk band requires human approval.";
                }
            }
        }
        String paramsJson = write(input.params());
        String factorsJson = write(mapper.valueToTree(factors));
        String canonicalHash = requestHasher.hash(id, agent.id(), input.action(), input.resource(), input.params());
        jdbc.update("INSERT INTO governance_requests (id,agent_id,action,resource,params,reason,decision,status,risk_score,risk_factors,explanation,canonical_hash,created_at,expires_at) VALUES (?,?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?)",
                id, agent.id(), input.action(), input.resource(), paramsJson, input.reason().trim(), decision, status, score, factorsJson, explanation, canonicalHash, Timestamp.from(now), expires==null?null:Timestamp.from(expires));
        Map<String,Object> decisionDetails=new LinkedHashMap<>();
        decisionDetails.put("action",input.action());decisionDetails.put("resource",input.resource());
        decisionDetails.put("decision",decision);decisionDetails.put("status",status);decisionDetails.put("riskScore",score);
        audit(agent.id(), "AGENT", "REQUEST_DECIDED", id, decisionDetails);
        return find(id);
    }

    @Transactional
    public GovernanceRequestResponse ownStatus(UUID id, UUID ownerId) {
        GovernanceRequestResponse result;
        try { result = queryOne(id); } catch (EmptyResultDataAccessException ex) { throw new RequestNotFoundException(id); }
        if (!result.agentId().equals(ownerId)) throw new RequestAccessDeniedException();
        if (Set.of("PENDING", "APPROVED").contains(result.status()) && result.expiresAt()!=null && !result.expiresAt().isAfter(clock.instant())) {
            int changed = jdbc.update("UPDATE governance_requests SET status='EXPIRED' WHERE id=? AND status IN ('PENDING','APPROVED') AND expires_at <= ?", id, Timestamp.from(clock.instant()));
            if (changed == 1) audit(null, "SYSTEM", "REQUEST_EXPIRED", id, Map.of("status","EXPIRED"));
            result = queryOne(id);
        }
        return result;
    }

    @Transactional
    public GovernanceRequestListResponse list(int page, int size, String status, String decision, String search, boolean pendingOnly) {
        if (status!=null && !Set.of("ALLOWED","BLOCKED","PENDING","APPROVED","REJECTED","EXPIRED","EXECUTING","EXECUTED","FAILED").contains(status)) throw new IllegalArgumentException("Invalid status.");
        if (decision!=null && !Set.of("ALLOW","BLOCK","HUMAN_APPROVAL").contains(decision)) throw new IllegalArgumentException("Invalid decision.");
        expirePendingRequests();
        StringBuilder where=new StringBuilder(" WHERE 1=1"); List<Object> args=new ArrayList<>();
        if (pendingOnly) where.append(" AND r.status='PENDING' AND r.decision='HUMAN_APPROVAL'");
        if (status!=null) {where.append(" AND r.status=?");args.add(status);}
        if (decision!=null) {where.append(" AND r.decision=?");args.add(decision);}
        if (!search.isBlank()) {where.append(" AND (position(lower(?) in lower(r.id::text))>0 OR position(lower(?) in lower(a.agent_code))>0 OR position(lower(?) in lower(r.action))>0 OR position(lower(?) in lower(r.resource))>0)");String term=search.toLowerCase(Locale.ROOT); for(int i=0;i<4;i++)args.add(term);}
        long total=jdbc.queryForObject("SELECT count(*) FROM governance_requests r JOIN agents a ON a.id=r.agent_id"+where,Long.class,args.toArray());
        args.add(size); args.add((long) page * size);
        List<GovernanceRequestResponse> items=jdbc.query(select()+where+" ORDER BY r.created_at DESC, r.id LIMIT ? OFFSET ?",this::map,args.toArray());
        return new GovernanceRequestListResponse(items,total);
    }

    private void expirePendingRequests() {
        List<UUID> expired = jdbc.query(
                "UPDATE governance_requests SET status='EXPIRED' WHERE status IN ('PENDING','APPROVED') AND expires_at<=? RETURNING id",
                (rs, row) -> rs.getObject(1, UUID.class), Timestamp.from(clock.instant()));
        for (UUID requestId : expired) audit(null, "SYSTEM", "REQUEST_EXPIRED", requestId, Map.of("status", "EXPIRED"));
    }

    @Transactional(noRollbackFor = RequestExpiredException.class)
    public GovernanceRequestResponse decide(UUID id, ApprovalDecisionRequest input, UUID reviewerId) {
        String currentStatus;
        try {
            currentStatus = jdbc.queryForObject("SELECT status FROM governance_requests WHERE id=? FOR UPDATE", String.class, id);
        } catch (EmptyResultDataAccessException ex) {
            throw new RequestNotFoundException(id);
        }
        GovernanceRequestResponse current = queryOne(id);
        if (!"PENDING".equals(currentStatus)) {
            if ("EXPIRED".equals(currentStatus)) throw new RequestExpiredException();
            throw new RequestConflictException();
        }
        Instant now = clock.instant();
        if (current.expiresAt() == null || !current.expiresAt().isAfter(now)) {
            jdbc.update("UPDATE governance_requests SET status='EXPIRED' WHERE id=? AND status='PENDING'", id);
            audit(null, "SYSTEM", "REQUEST_EXPIRED", id, Map.of("status","EXPIRED"));
            throw new RequestExpiredException();
        }
        String nextStatus = input.decision() == ApprovalDecisionRequest.Decision.APPROVE ? "APPROVED" : "REJECTED";
        int updated = jdbc.update("UPDATE governance_requests SET status=?, reviewer_id=?, review_comment=?, decided_at=?, approved_request_hash=CASE WHEN ?='APPROVE' THEN canonical_hash ELSE NULL END WHERE id=? AND status='PENDING'",
                nextStatus, reviewerId, input.comment().trim(), Timestamp.from(now), input.decision().name(), id);
        if (updated != 1) throw new RequestConflictException();
        String eventType=input.decision()==ApprovalDecisionRequest.Decision.APPROVE?"APPROVAL_GRANTED":"APPROVAL_REJECTED";
        audit(reviewerId, "USER", eventType, id, Map.of("decision",input.decision().name(),"status",nextStatus));
        return queryOne(id);
    }

    private GovernanceRequestResponse find(UUID id) { return queryOne(id); }
    private GovernanceRequestResponse queryOne(UUID id) {
        return jdbc.queryForObject(select()+" WHERE r.id=?",this::map,id);
    }
    private String select() {
        return "SELECT r.id,r.agent_id,a.agent_code,a.name AS agent_name,r.action,r.resource,r.params::text,r.reason,r.decision,r.status,r.risk_score,r.risk_factors::text,r.explanation,r.created_at,r.expires_at FROM governance_requests r JOIN agents a ON a.id=r.agent_id";
    }
    private GovernanceRequestResponse map(ResultSet rs,int row) throws SQLException {
        try {
            JsonNode params=redactParams(rs.getString("action"), mapper.readTree(rs.getString("params")));
            List<String> risk=mapper.readValue(rs.getString("risk_factors"),mapper.getTypeFactory().constructCollectionType(List.class,String.class));
            Integer score=(Integer)rs.getObject("risk_score");
            return new GovernanceRequestResponse(rs.getObject("id",UUID.class),rs.getObject("agent_id",UUID.class),rs.getString("agent_code"),rs.getString("agent_name"),rs.getString("action"),rs.getString("resource"),params,"[redacted]",rs.getString("decision"),rs.getString("status"),score,risk,rs.getString("explanation"),rs.getTimestamp("created_at").toInstant(),rs.getTimestamp("expires_at")==null?null:rs.getTimestamp("expires_at").toInstant());
        } catch (JsonProcessingException e) { throw new SQLException("Stored request data is invalid.",e); }
    }
    private void audit(UUID actorId,String actorType,String event,UUID requestId,Map<String,?> details) {
        jdbc.update("INSERT INTO audit_events (id,actor_id,actor_type,event_type,entity_type,entity_id,details) VALUES (?,?,?,?, 'REQUEST', ?, ?::jsonb)",UUID.randomUUID(),actorId,actorType,event,requestId,write(mapper.valueToTree(details)));
    }
    private JsonNode redactParams(String action, JsonNode params) {
        var redacted = mapper.createObjectNode();
        switch (action) {
            case "READ_CUSTOMERS" -> copyFields(params, redacted, "filter", "limit", "fields");
            case "SEND_BULK_EMAIL" -> copyFields(params, redacted, "recipientSegment", "recipientCount");
            case "DELETE_FILE" -> copyFields(params, redacted, "reasonCode");
            case "CHANGE_SECURITY_SETTING" -> copyFields(params, redacted, "settingKey");
            default -> { }
        }
        return redacted;
    }
    private void copyFields(JsonNode source, com.fasterxml.jackson.databind.node.ObjectNode destination, String... names) {
        for (String name : names) if (source.has(name)) destination.set(name, source.get(name));
    }
    private String write(JsonNode node) { try{return mapper.writeValueAsString(node);}catch(JsonProcessingException e){throw new IllegalStateException("Could not encode request data.",e);} }

    private void validateParams(JsonNode params,ActionSpec spec) {
        if (!params.isObject()) throw new IllegalArgumentException("Action parameters must be an object.");
        Set<String> keys=new HashSet<>();params.fieldNames().forEachRemaining(keys::add);
        Set<String> allowed=new HashSet<>(spec.required());allowed.addAll(spec.optional());
        if (!keys.containsAll(spec.required()) || !allowed.containsAll(keys)) throw new IllegalArgumentException("Action parameters do not match the action schema.");
        for(String key:keys) if(params.get(key).isNull()) throw new IllegalArgumentException("Action parameter type is invalid.");
        Set<String> numeric=Set.of("limit","recipientCount");
        for(String key:keys) {
            JsonNode value=params.get(key);
            if(key.equals("fields")) {
                if(!value.isArray() || value.isEmpty() || value.size()>10) throw new IllegalArgumentException("Customer fields are invalid.");
            } else if(numeric.contains(key)) {
                if(!value.isIntegralNumber()) throw new IllegalArgumentException("Numeric action parameter is invalid.");
            } else if(!value.isTextual()) throw new IllegalArgumentException("Action parameter type is invalid.");
        }
        JsonNode fields=params.get("fields"); if(fields!=null) for(JsonNode field:fields) if(!field.isTextual() || !Set.of("customerId","name","segment","status","lastActiveDate").contains(field.asText())) throw new IllegalArgumentException("Customer fields are invalid.");
        JsonNode limit=params.get("limit"); if(limit!=null && (limit.asInt()<1 || limit.asInt()>100)) throw new IllegalArgumentException("Customer limit is invalid.");
        JsonNode count=params.get("recipientCount"); if(count!=null && (count.asInt()<1 || count.asInt()>10000)) throw new IllegalArgumentException("Recipient count is invalid.");
        JsonNode filter=params.get("filter");if(filter!=null&&!Set.of("ALL","ACTIVE","INACTIVE").contains(filter.asText()))throw new IllegalArgumentException("Customer filter is invalid.");
        JsonNode segment=params.get("recipientSegment");if(segment!=null&&!Set.of("INACTIVE","ALL_SYNTHETIC").contains(segment.asText()))throw new IllegalArgumentException("Recipient segment is invalid.");
        JsonNode path=params.get("filePath");if(path!=null&&(!path.asText().matches("^[A-Za-z0-9_./-]{3,120}$")||path.asText().contains("..")))throw new IllegalArgumentException("Sandbox path is invalid.");
        JsonNode key=params.get("settingKey");if(key!=null&&!Set.of("mfa.required","approval.expiryMinutes","audit.retentionDays").contains(key.asText()))throw new IllegalArgumentException("Security setting is invalid.");
        validateText(params,"reportId",3,40,"^[A-Za-z0-9_-]+$");
        validateText(params,"section",2,60,null); validateText(params,"summary",3,1000,null);
        validateText(params,"recipient",3,120,null); if(params.has("recipient")&&!params.get("recipient").asText().matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"))throw new IllegalArgumentException("Recipient address is invalid.");
        validateText(params,"subject",2,160,null); validateText(params,"body",3,2000,null); validateText(params,"bodyPreview",3,500,null);
        validateText(params,"campaignId",3,40,"^[A-Za-z0-9_-]+$"); validateText(params,"newValue",1,64,null);
        validateText(params,"filePath",3,120,"^[A-Za-z0-9_./-]+$");
        JsonNode reasonCode=params.get("reasonCode");if(reasonCode!=null&&!Set.of("RETENTION_CLEANUP","DUPLICATE_ARCHIVE").contains(reasonCode.asText()))throw new IllegalArgumentException("File reason code is invalid.");
    }

    private void validateText(JsonNode object,String field,int min,int max,String pattern) {
        JsonNode value=object.get(field);
        if(value==null)return;
        String text=value.asText();
        if(text.length()<min||text.length()>max||(pattern!=null&&!text.matches(pattern)))throw new IllegalArgumentException("Action parameter is outside the allowed format.");
    }
}
