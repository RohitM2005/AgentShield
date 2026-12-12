package com.agentshield.dashboard;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class DashboardService {
    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final ObjectMapper mapper;

    public DashboardService(JdbcTemplate jdbc,Clock clock,ObjectMapper mapper){this.jdbc=jdbc;this.clock=clock;this.mapper=mapper;}

    @Transactional
    public DashboardStatsResponse stats(){
        List<UUID> expired=jdbc.query("UPDATE governance_requests SET status='EXPIRED' WHERE status IN ('PENDING','APPROVED') AND expires_at<=? RETURNING id",
                (rs,row)->rs.getObject(1,UUID.class),Timestamp.from(clock.instant()));
        for(UUID id:expired)auditExpiration(id);
        return jdbc.queryForObject("SELECT count(*) AS total_requests, " +
                        "count(*) FILTER (WHERE decision='ALLOW') AS allowed, " +
                        "count(*) FILTER (WHERE decision='BLOCK') AS blocked, " +
                        "count(*) FILTER (WHERE status='PENDING') AS pending, " +
                        "count(*) FILTER (WHERE status='EXECUTED') AS executed, " +
                        "count(*) FILTER (WHERE risk_score BETWEEN 0 AND 29) AS low, " +
                        "count(*) FILTER (WHERE risk_score BETWEEN 30 AND 69) AS medium, " +
                        "count(*) FILTER (WHERE risk_score BETWEEN 70 AND 100) AS high FROM governance_requests",
                (rs,row)->new DashboardStatsResponse(rs.getLong("total_requests"),rs.getLong("allowed"),rs.getLong("blocked"),rs.getLong("pending"),rs.getLong("executed"),
                        new RiskDistribution(rs.getLong("low"),rs.getLong("medium"),rs.getLong("high"))));
    }

    private void auditExpiration(UUID requestId){
        try{
            jdbc.update("INSERT INTO audit_events(id,actor_id,actor_type,event_type,entity_type,entity_id,details) VALUES (?,NULL,'SYSTEM','REQUEST_EXPIRED','REQUEST',?,?::jsonb)",
                    UUID.randomUUID(),requestId,mapper.writeValueAsString(Map.of("status","EXPIRED")));
        }catch(JsonProcessingException ex){throw new IllegalStateException("Could not record request expiry.",ex);}
    }
}
