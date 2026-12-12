package com.agentshield.execution;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.Map;
import java.util.UUID;

@Service
public class SandboxExecutionService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final Clock clock;

    public SandboxExecutionService(JdbcTemplate jdbc,ObjectMapper mapper,Clock clock) { this.jdbc=jdbc;this.mapper=mapper;this.clock=clock; }

    @Transactional
    public Object complete(ExecutionClaim claim) {
        Instant completedAt=clock.instant();
        String effectType=effectType(claim.action());
        String summary;
        switch (claim.action()) {
            case "READ_CUSTOMERS" -> {
                String filter=claim.params().path("filter").asText();
                int available=jdbc.queryForObject("SELECT count(*) FROM synthetic_customers WHERE ?='ALL' OR status=?",Integer.class,filter,filter);
                int count=Math.min(available,claim.params().path("limit").asInt());
                summary="Read "+count+" synthetic customer records in the sandbox (simulated).";
            }
            case "UPDATE_REPORT" -> {
                String reportId=claim.params().path("reportId").asText();
                String section=claim.params().path("section").asText();
                String text=claim.params().path("summary").asText();
                jdbc.update("INSERT INTO synthetic_reports(report_id,section,summary,updated_by_request,updated_at) VALUES (?,?,?,?,?) "+
                                "ON CONFLICT(report_id,section) DO UPDATE SET summary=EXCLUDED.summary,updated_by_request=EXCLUDED.updated_by_request,updated_at=EXCLUDED.updated_at",
                        reportId,section,text,claim.requestId(),Timestamp.from(completedAt));
                summary="Updated a synthetic report section in the sandbox (simulated).";
            }
            case "DRAFT_EMAIL" -> {
                jdbc.update("INSERT INTO synthetic_email_drafts(id,request_id,recipient,subject,body,created_at) VALUES (?,?,?,?,?,?)",
                        UUID.randomUUID(),claim.requestId(),claim.params().path("recipient").asText(),claim.params().path("subject").asText(),claim.params().path("body").asText(),Timestamp.from(completedAt));
                summary="Saved one synthetic email draft in the sandbox (simulated).";
            }
            case "SEND_BULK_EMAIL" -> {
                jdbc.update("INSERT INTO synthetic_outbox(id,request_id,campaign_id,recipient_segment,recipient_count,subject,body_preview,created_at) VALUES (?,?,?,?,?,?,?,?)",
                        UUID.randomUUID(),claim.requestId(),claim.params().path("campaignId").asText(),claim.params().path("recipientSegment").asText(),claim.params().path("recipientCount").asInt(),claim.params().path("subject").asText(),claim.params().path("bodyPreview").asText(),Timestamp.from(completedAt));
                summary="Recorded "+claim.params().path("recipientCount").asInt()+" synthetic recipients in the sandbox outbox (simulated; no real email sent).";
            }
            case "DELETE_FILE" -> {
                int deleted=jdbc.update("DELETE FROM synthetic_archive_files WHERE path=?",claim.params().path("filePath").asText());
                if(deleted==0) return fail(claim,completedAt,"SANDBOX_RESOURCE_NOT_FOUND","The requested synthetic archive fixture was not found.");
                summary="Removed one synthetic archive file from the sandbox (simulated).";
            }
            case "CHANGE_SECURITY_SETTING" -> {
                int changed=jdbc.update("UPDATE synthetic_settings SET setting_value=?,updated_by_request=?,updated_at=? WHERE setting_key=?",
                        claim.params().path("newValue").asText(),claim.requestId(),Timestamp.from(completedAt),claim.params().path("settingKey").asText());
                if(changed==0) return fail(claim,completedAt,"SANDBOX_RESOURCE_NOT_FOUND","The requested synthetic setting was not found.");
                summary="Updated one synthetic demo setting (simulated).";
            }
            default -> throw new IntegrityViolationException();
        }

        ExecutionResult result=new ExecutionResult(summary,effectType,true);
        jdbc.update("INSERT INTO synthetic_effects(id,request_id,effect_type,summary,payload,created_at) VALUES (?,?,?,?,?::jsonb,?)",
                UUID.randomUUID(),claim.requestId(),effectType,summary,json(claim.params()),Timestamp.from(completedAt));
        jdbc.update("UPDATE execution_records SET status='EXECUTED',completed_at=?,result=?::jsonb WHERE id=? AND status='EXECUTING'",
                Timestamp.from(completedAt),json(mapper.valueToTree(result)),claim.executionId());
        jdbc.update("UPDATE governance_requests SET status='EXECUTED' WHERE id=? AND status='EXECUTING'",claim.requestId());
        audit(claim,"REQUEST_EXECUTED",Map.of("executionId",claim.executionId().toString(),"status","EXECUTED","effectType",effectType));
        return new ExecutedResponse(claim.executionId(),claim.requestId(),"EXECUTED",completedAt,result);
    }

    private FailedResponse fail(ExecutionClaim claim,Instant at,String code,String message) {
        ExecutionError error=new ExecutionError(code,message,false);
        jdbc.update("UPDATE execution_records SET status='FAILED',completed_at=?,failure=?::jsonb WHERE id=? AND status='EXECUTING'",
                Timestamp.from(at),json(mapper.valueToTree(error)),claim.executionId());
        jdbc.update("UPDATE governance_requests SET status='FAILED' WHERE id=? AND status='EXECUTING'",claim.requestId());
        audit(claim,"EXECUTION_FAILED",Map.of("executionId",claim.executionId().toString(),"status","FAILED","code",code));
        return new FailedResponse(claim.executionId(),claim.requestId(),"FAILED",at,error);
    }

    private String effectType(String action) {
        return switch(action) {
            case "READ_CUSTOMERS" -> "SANDBOX_DB_READ";
            case "UPDATE_REPORT" -> "SANDBOX_FILE_WRITE";
            case "DRAFT_EMAIL" -> "SANDBOX_EMAIL_DRAFT";
            case "SEND_BULK_EMAIL" -> "SANDBOX_OUTBOX_SEND";
            case "DELETE_FILE" -> "SANDBOX_FILE_DELETE";
            case "CHANGE_SECURITY_SETTING" -> "SANDBOX_CONFIG_UPDATE";
            default -> throw new IntegrityViolationException();
        };
    }

    private String json(Object value) {
        try{return mapper.writeValueAsString(value);}
        catch(JsonProcessingException ex){throw new IllegalStateException("Could not encode sandbox result.",ex);}
    }

    private void audit(ExecutionClaim claim,String event,Map<String,String> details) {
        jdbc.update("INSERT INTO audit_events(id,actor_id,actor_type,event_type,entity_type,entity_id,details) VALUES (?,?, 'AGENT',?,'REQUEST',?,?::jsonb)",
                UUID.randomUUID(),claim.agentId(),event,claim.requestId(),json(details));
    }
}
