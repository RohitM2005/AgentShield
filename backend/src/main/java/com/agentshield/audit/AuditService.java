package com.agentshield.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class AuditService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AuditService(JdbcTemplate jdbc,ObjectMapper mapper){this.jdbc=jdbc;this.mapper=mapper;}

    @Transactional(readOnly=true)
    public AuditEventListResponse list(int page,int size,UUID requestId,String eventType,String search){
        StringBuilder where=new StringBuilder(" WHERE 1=1");
        List<Object> args=new ArrayList<>();
        if(requestId!=null){where.append(" AND e.entity_type IN ('REQUEST','CONTROLLED_FILE') AND e.entity_id=?");args.add(requestId);}
        if(eventType!=null){where.append(" AND e.event_type=?");args.add(eventType);}
        if(!search.isBlank()){
            where.append(" AND (position(lower(?) in lower(e.id::text))>0 OR position(lower(?) in lower(CASE WHEN e.entity_type IN ('REQUEST','CONTROLLED_FILE') THEN e.entity_id::text ELSE '' END))>0 OR position(lower(?) in lower(e.event_type))>0 OR position(lower(?) in lower(COALESCE(e.actor_id::text,'AgentShield')))>0)");
            String term=search.toLowerCase(Locale.ROOT);for(int i=0;i<4;i++)args.add(term);
        }
        String joins=" FROM audit_events e";
        Long total=jdbc.queryForObject("SELECT count(*)"+joins+where,Long.class,args.toArray());
        args.add(size);args.add((long)page*size);
        List<AuditEventResponse> items=jdbc.query("SELECT e.id,CASE WHEN e.entity_type IN ('REQUEST','CONTROLLED_FILE') THEN e.entity_id ELSE NULL END AS request_id,e.event_type,COALESCE(e.actor_id::text,'AgentShield') AS actor,e.details::text,e.created_at"+joins+where+" ORDER BY e.created_at DESC,e.event_sequence DESC LIMIT ? OFFSET ?",this::map,args.toArray());
        return new AuditEventListResponse(items,total==null?0:total);
    }

    private AuditEventResponse map(ResultSet rs,int row)throws SQLException{
        try{
            String detailsText=rs.getString("details");
            JsonNode stored=mapper.readTree(detailsText);
            ObjectNode details=mapper.createObjectNode();
            for(String key:visibleDetails(rs.getString("event_type")))if(stored.has(key))details.set(key,stored.get(key));
            UUID requestId=(UUID)rs.getObject("request_id");
            return new AuditEventResponse(rs.getObject("id",UUID.class),requestId,rs.getString("event_type"),rs.getString("actor"),details,rs.getTimestamp("created_at").toInstant());
        }catch(JsonProcessingException ex){throw new SQLException("Stored audit details are invalid.",ex);}
    }

    private List<String> visibleDetails(String eventType){
        return switch(eventType){
            case "AGENT_REGISTERED" -> List.of("agentId","status");
            case "AGENT_STATUS_CHANGED" -> List.of("agentId","previousStatus","status");
            case "DEMO_AGENT_PROVISIONED" -> List.of("agentId","grantsAdded");
            case "REQUEST_DECIDED" -> List.of("action","resource","decision","status","riskScore");
            case "REQUEST_EXPIRED" -> List.of("status");
            case "APPROVAL_GRANTED","APPROVAL_REJECTED" -> List.of("decision","status");
            case "EXECUTION_CLAIMED" -> List.of("executionId","status");
            case "REQUEST_EXECUTED" -> List.of("executionId","status","effectType");
            case "EXECUTION_FAILED" -> List.of("executionId","status","code");
            case "CONTROLLED_FILE_SANDBOX_INITIALIZED" -> List.of("sandboxInstanceId");
            case "CONTROLLED_FILE_SANDBOX_RETIRED" -> List.of("sandboxInstanceId","retiredReason");
            case "CONTROLLED_FILE_REQUEST_CREATED" -> List.of("action","resourceId","fixtureId","sandboxInstanceId","expectedRevision","decision");
            case "CONTROLLED_FILE_REQUEST_EXPIRED" -> List.of("decision");
            case "CONTROLLED_FILE_APPROVAL_GRANTED","CONTROLLED_FILE_APPROVAL_REJECTED" -> List.of("decision","action","resourceId","fixtureId","sandboxInstanceId","expectedRevision","comment");
            case "CONTROLLED_FILE_EXECUTION_CLAIMED" -> List.of("executionId","action","resourceId","fixtureId","sandboxInstanceId","expectedRevision");
            case "CONTROLLED_FILE_EXECUTED","CONTROLLED_FILE_FAILED" -> List.of("executionId","sandboxInstanceId","fixtureId","receiptOutcome","reasonCode","beforeRevision","afterRevision");
            case "CONTROLLED_FILE_EXECUTION_UNCERTAIN" -> List.of("executionId","sandboxInstanceId","fixtureId","expectedRevision","receiptOutcome","reasonCode");
            case "CONTROLLED_FILE_EXECUTION_RECONCILED" -> List.of("executionId","sandboxInstanceId","fixtureId","receiptOutcome","reasonCode");
            default -> List.of();
        };
    }
}
