package com.agentshield.controlledfiles;

import com.agentshield.agents.AgentKeyService;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ExecuteFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.FixtureSnapshot;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupReply;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupStatusFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptLookupFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.WorkerReadyFrame;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "AGENTSHIELD_RUN_DB_TESTS", matches = "true")
class ControlledFileGovernanceIntegrationTest {

    @TestConfiguration
    static class StubWorkerConfig {
        @Bean
        @Primary
        StubControlledFileWorkerClient testControlledFileWorkerClient() {
            return new StubControlledFileWorkerClient();
        }
    }

    static class StubControlledFileWorkerClient implements ControlledFileWorkerClient {
        private volatile WorkerReadyFrame activeReady;
        private final Map<UUID, Boolean> aliveSandboxes = new ConcurrentHashMap<>();
        private volatile Function<ExecuteFrame, Optional<ReceiptFrame>> executeHandler = f -> Optional.empty();
        private volatile Function<ReceiptLookupFrame, Optional<LookupReply>> lookupHandler = f -> Optional.empty();

        void reset(UUID workerId, UUID sandboxId) {
            aliveSandboxes.clear();
            aliveSandboxes.put(sandboxId, true);
            activeReady = new WorkerReadyFrame("worker_ready", 1, workerId, sandboxId, Map.of(
                    "report", new FixtureSnapshot(true, 0),
                    "archive", new FixtureSnapshot(true, 0)));
            executeHandler = frame -> Optional.of(new ReceiptFrame(
                    "receipt", 1, frame.executionId(), frame.requestId(), frame.approvedProposalHash(),
                    frame.sandboxInstanceId(), frame.operation(), frame.fixtureId(),
                    frame.expectedRevision(),
                    "READ".equals(frame.operation()) ? frame.expectedRevision() : frame.expectedRevision() + 1,
                    "APPLIED", Instant.now(), "OPERATION_APPLIED"));
            lookupHandler = frame -> Optional.of(new LookupReply(null, new LookupStatusFrame(
                    "lookup_status", 1, frame.sandboxInstanceId(), frame.executionId(), "UNKNOWN")));
        }

        void setAlive(UUID sandboxId, boolean alive) {
            aliveSandboxes.put(sandboxId, alive);
        }

        void setExecuteHandler(Function<ExecuteFrame, Optional<ReceiptFrame>> handler) {
            this.executeHandler = handler;
        }

        void setLookupHandler(Function<ReceiptLookupFrame, Optional<LookupReply>> handler) {
            this.lookupHandler = handler;
        }

        @Override
        public boolean isEnabled() {
            return false;
        }

        @Override
        public Optional<WorkerReadyFrame> startNewWorker() {
            return Optional.ofNullable(activeReady);
        }

        @Override
        public Optional<WorkerReadyFrame> activeWorkerReady() {
            return Optional.ofNullable(activeReady);
        }

        @Override
        public boolean isAlive(UUID sandboxInstanceId) {
            return Boolean.TRUE.equals(aliveSandboxes.get(sandboxInstanceId));
        }

        @Override
        public Optional<ReceiptFrame> dispatchExecute(ExecuteFrame frame) {
            return executeHandler.apply(frame);
        }

        @Override
        public Optional<LookupReply> lookupReceipt(ReceiptLookupFrame frame) {
            return lookupHandler.apply(frame);
        }

        @Override
        public void stopWorker(UUID sandboxInstanceId) {
            if (sandboxInstanceId != null) {
                aliveSandboxes.put(sandboxInstanceId, false);
            }
        }
    }

    @Autowired MockMvc mockMvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired AgentKeyService agentKeyService;
    @Autowired JwtEncoder jwtEncoder;
    @Autowired ControlledFileService controlledFileService;
    @Autowired StubControlledFileWorkerClient stubWorker;

    private UUID adminId;
    private UUID approverId;
    private UUID agent1Id;
    private String agent1Key;
    private UUID agent2Id;
    private String agent2Key;
    private UUID sandboxId;

    @BeforeEach
    void setupIsolatedState() {
        jdbc.update("DELETE FROM controlled_file_executions");
        jdbc.update("DELETE FROM controlled_file_requests");
        jdbc.update("DELETE FROM controlled_file_fixtures");
        jdbc.update("DELETE FROM controlled_file_sandboxes");
        jdbc.update("DELETE FROM synthetic_effects");
        jdbc.update("DELETE FROM execution_records");
        jdbc.update("DELETE FROM governance_requests");
        jdbc.update("DELETE FROM agent_permissions");
        jdbc.update("DELETE FROM agents");
        jdbc.update("DELETE FROM users");

        adminId = UUID.fromString("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
        approverId = UUID.fromString("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
        jdbc.update("INSERT INTO users (id, email, password_hash, role) VALUES (?, 'admin@test.local', 'hash', 'ADMIN')", adminId);
        jdbc.update("INSERT INTO users (id, email, password_hash, role) VALUES (?, 'approver@test.local', 'hash', 'APPROVER')", approverId);

        agent1Id = UUID.fromString("11111111-1111-4111-8111-111111111111");
        agent2Id = UUID.fromString("22222222-2222-4222-8222-222222222222");
        agent1Key = agentKeyService.generate();
        agent2Key = agentKeyService.generate();
        jdbc.update("INSERT INTO agents (id, agent_code, name, status, api_key_hash) VALUES (?, 'AGT-CF1', 'CF Agent 1', 'ACTIVE', ?)",
                agent1Id, agentKeyService.hash(agent1Key));
        jdbc.update("INSERT INTO agents (id, agent_code, name, status, api_key_hash) VALUES (?, 'AGT-CF2', 'CF Agent 2', 'ACTIVE', ?)",
                agent2Id, agentKeyService.hash(agent2Key));

        jdbc.update("INSERT INTO agent_permissions (agent_id, action, resource_id) VALUES (?, 'FILE_READ', 'synthetic-file:report')", agent1Id);
        jdbc.update("INSERT INTO agent_permissions (agent_id, action, resource_id) VALUES (?, 'FILE_UPDATE', 'synthetic-file:report')", agent1Id);
        jdbc.update("INSERT INTO agent_permissions (agent_id, action, resource_id) VALUES (?, 'FILE_DELETE', 'synthetic-file:archive')", agent1Id);
        jdbc.update("INSERT INTO agent_permissions (agent_id, action, resource_id) VALUES (?, 'READ_CUSTOMERS', 'customers-db')", agent1Id);

        sandboxId = UUID.randomUUID();
        UUID workerId = UUID.randomUUID();
        stubWorker.reset(workerId, sandboxId);
        controlledFileService.registerWorkerReady(stubWorker.activeWorkerReady().orElseThrow());
    }

    private String jwtFor(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("agentshield-backend")
                .audience(List.of("agentshield-api"))
                .subject(userId.toString())
                .claim("roles", List.of(role))
                .issuedAt(now)
                .expiresAt(now.plusSeconds(600))
                .build();
        return jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @Test
    void enforcesScopedPermissionsApprovalAtomicClaimRevisionAdvanceAndReplayProtection() throws Exception {
        // Agent 2 has no FILE_UPDATE permission -> 403
        mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent2Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_UPDATE","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Unauthorized attempt"}
                                """.formatted(sandboxId)))
                .andExpect(status().isForbidden());

        // Canonical action must not bleed into controlled-files, and controlled-file action must not bleed into /api/requests.
        mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"READ_CUSTOMERS","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Wrong action"}
                                """.formatted(sandboxId)))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_READ","resource":"synthetic-file:report","params":{},"reason":"Wrong endpoint"}
                                """))
                .andExpect(status().isBadRequest());

        // Agent 1 proposes FILE_UPDATE at expectedRevision 0 -> 201 PENDING
        MvcResult proposeRes = mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_UPDATE","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Apply reviewed report update"}
                                """.formatted(sandboxId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.decision").value("HUMAN_APPROVAL"))
                .andReturn();
        String reqId = mapper.readTree(proposeRes.getResponse().getContentAsString()).get("id").asText();

        // Ordinary agent cannot view pending queue or approve
        mockMvc.perform(get("/api/controlled-files/requests/pending").header("X-API-Key", agent1Key))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/controlled-files/approvals/" + reqId + "/decision")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"decision\":\"APPROVE\",\"comment\":\"Self approval attempt\"}"))
                .andExpect(status().isForbidden());

        // Approver approves -> APPROVED
        String approverJwt = jwtFor(approverId, "APPROVER");
        mockMvc.perform(post("/api/controlled-files/approvals/" + reqId + "/decision")
                        .header("Authorization", "Bearer " + approverJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"decision\":\"APPROVE\",\"comment\":\"Approved synthetic update\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"));

        // Non-owning agent cannot claim -> 403
        mockMvc.perform(post("/api/controlled-files/executions/claim")
                        .header("X-API-Key", agent2Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + reqId + "\"}"))
                .andExpect(status().isForbidden());

        // Owning agent claims and executes -> EXECUTED, revision 0 -> 1
        mockMvc.perform(post("/api/controlled-files/executions/claim")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + reqId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.execution.receiptOutcome").value("APPLIED"))
                .andExpect(jsonPath("$.execution.beforeRevision").value(0))
                .andExpect(jsonPath("$.execution.afterRevision").value(1));

        // Replay claim is rejected -> 409
        mockMvc.perform(post("/api/controlled-files/executions/claim")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + reqId + "\"}"))
                .andExpect(status().isConflict());

        // Stale revision 0 is rejected -> 409 REVISION_MISMATCH
        mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_READ","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Stale revision check"}
                                """.formatted(sandboxId)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("REVISION_MISMATCH"));

        // Admin audit query returns correlated CONTROLLED_FILE events
        String adminJwt = jwtFor(adminId, "ADMIN");
        mockMvc.perform(get("/api/audit?requestId=" + reqId)
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(4)));
    }

    @Test
    void retainsFixtureLockOnUncertainOutcomeAndRequiresTrustedLookupReconciliation() throws Exception {
        String approverJwt = jwtFor(approverId, "APPROVER");
        String adminJwt = jwtFor(adminId, "ADMIN");

        MvcResult proposeRes = mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_DELETE","resourceId":"synthetic-file:archive","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Archive deletion test"}
                                """.formatted(sandboxId)))
                .andExpect(status().isCreated())
                .andReturn();
        String reqId = mapper.readTree(proposeRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(post("/api/controlled-files/approvals/" + reqId + "/decision")
                        .header("Authorization", "Bearer " + approverJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"decision\":\"APPROVE\",\"comment\":\"Approved delete for recovery test\"}"))
                .andExpect(status().isOk());

        // Simulate lost receipt / timeout -> UNCERTAIN
        stubWorker.setExecuteHandler(frame -> Optional.empty());

        MvcResult claimRes = mockMvc.perform(post("/api/controlled-files/executions/claim")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + reqId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTING"))
                .andExpect(jsonPath("$.execution.status").value("UNCERTAIN"))
                .andReturn();

        JsonNode claimJson = mapper.readTree(claimRes.getResponse().getContentAsString());
        String execId = claimJson.get("execution").get("executionId").asText();
        String approvedHash = claimJson.get("approvedRequestHash").asText();

        // Another request for archive must be blocked while fixture reservation is locked
        mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_DELETE","resourceId":"synthetic-file:archive","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Concurrent attempt"}
                                """.formatted(sandboxId)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("FIXTURE_RESERVED"));

        // Admin cannot pass a manual body to reconcile -> 400
        mockMvc.perform(post("/api/controlled-files/executions/" + execId + "/reconcile")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"revision\":1}"))
                .andExpect(status().isBadRequest());

        // Live lookup UNKNOWN keeps reservation locked -> 409 EXECUTION_UNRESOLVED
        mockMvc.perform(post("/api/controlled-files/executions/" + execId + "/reconcile")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("EXECUTION_UNRESOLVED"));

        // Live worker subsequently supplies stored APPLIED receipt -> resolves cleanly
        stubWorker.setLookupHandler(lookup -> Optional.of(new LookupReply(new ReceiptFrame(
                "receipt", 1, UUID.fromString(execId), UUID.fromString(reqId), approvedHash,
                sandboxId, "DELETE", "archive", 0, 1, "APPLIED",
                Instant.now(), "OPERATION_APPLIED"), null)));

        mockMvc.perform(post("/api/controlled-files/executions/" + execId + "/reconcile")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.execution.receiptOutcome").value("APPLIED"));

        // Fixture present=false now, reservation cleared, sandbox can be retired
        MvcResult sandboxAfter = mockMvc.perform(get("/api/controlled-files/sandbox")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode archiveNode = mapper.readTree(sandboxAfter.getResponse().getContentAsString()).get("fixtures").get(0);
        assertEquals("archive", archiveNode.get("fixtureId").asText());
        assertFalse(archiveNode.get("present").asBoolean());
        assertFalse(archiveNode.get("reserved").asBoolean());
        assertEquals(1, archiveNode.get("currentRevision").asInt());

        mockMvc.perform(post("/api/controlled-files/sandboxes/" + sandboxId + "/retire")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"End of isolated test run\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RETIRED"));
    }

    @Test
    void releasesReservationOnlyOnNotAppliedReceiptAndPreservesCanonicalScenarios() throws Exception {
        String approverJwt = jwtFor(approverId, "APPROVER");
        MvcResult proposeRes = mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_UPDATE","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Not applied rollback test"}
                                """.formatted(sandboxId)))
                .andExpect(status().isCreated())
                .andReturn();
        String reqId = mapper.readTree(proposeRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(post("/api/controlled-files/approvals/" + reqId + "/decision")
                        .header("Authorization", "Bearer " + approverJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"decision\":\"APPROVE\",\"comment\":\"Approve not applied check\"}"))
                .andExpect(status().isOk());

        stubWorker.setExecuteHandler(frame -> Optional.of(new ReceiptFrame(
                "receipt", 1, frame.executionId(), frame.requestId(), frame.approvedProposalHash(),
                frame.sandboxInstanceId(), frame.operation(), frame.fixtureId(),
                0, 0, "NOT_APPLIED", Instant.now(), "EXPIRED_BEFORE_IO")));

        mockMvc.perform(post("/api/controlled-files/executions/claim")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + reqId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FAILED"))
                .andExpect(jsonPath("$.execution.receiptOutcome").value("NOT_APPLIED"));

        // Reservation released and revision preserved at 0 -> new request succeeds
        mockMvc.perform(post("/api/controlled-files/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"FILE_READ","resourceId":"synthetic-file:report","sandboxInstanceId":"%s","expectedRevision":0,"reason":"Confirm lock released"}
                                """.formatted(sandboxId)))
                .andExpect(status().isCreated());

        // Existing canonical scenario endpoint remains unaffected
        MvcResult canonicalRes = mockMvc.perform(post("/api/requests")
                        .header("X-API-Key", agent1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"READ_CUSTOMERS","resource":"customers-db","params":{"filter":"ACTIVE","limit":2,"fields":["segment","name"]},"reason":"Canonical smoke"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.decision").value("ALLOW"))
                .andReturn();
        assertTrue(canonicalRes.getResponse().getContentAsString().contains("READ_CUSTOMERS"));
    }
}
