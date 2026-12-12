package com.agentshield.controlledfiles;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.agents.AgentStatus;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileExecutionResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileRequestListResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileRequestResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileSandboxResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.FixtureStateResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ProposeControlledFileRequest;
import com.agentshield.controlledfiles.ControlledFileDtos.RetireSandboxRequest;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ExecuteFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.FixtureSnapshot;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupReply;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptLookupFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.WorkerReadyFrame;
import com.agentshield.execution.CanonicalRequestHasher;
import com.agentshield.requests.ApprovalDecisionRequest;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class ControlledFileService {
    private static final String BASE_SELECT = """
            SELECT r.id, r.agent_id, a.agent_code, a.name AS agent_name, r.sandbox_instance_id,
                   r.action, r.resource_id, r.fixture_id, r.expected_revision, r.reason,
                   r.decision, r.status, r.canonical_hash, r.approved_request_hash,
                   r.review_comment, r.created_at, r.decided_at, r.expires_at,
                   e.execution_id, e.status AS exec_status, e.receipt_outcome,
                   e.before_revision, e.after_revision, e.reason_code,
                   e.claim_expires_at, e.claimed_at, e.receipt_completed_at, e.reconciled_at
            FROM controlled_file_requests r
            JOIN agents a ON a.id = r.agent_id
            LEFT JOIN controlled_file_executions e ON e.request_id = r.id
            """;

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CanonicalRequestHasher hasher;
    private final Clock clock;
    private final ControlledFileProperties properties;
    private final ControlledFileWorkerClient workerClient;
    private final TransactionTemplate writeTx;
    private final TransactionTemplate readTx;

    public ControlledFileService(JdbcTemplate jdbc, ObjectMapper mapper, CanonicalRequestHasher hasher,
                                 Clock clock, ControlledFileProperties properties,
                                 ControlledFileWorkerClient workerClient,
                                 PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.hasher = hasher;
        this.clock = clock;
        this.properties = properties;
        this.workerClient = workerClient;
        this.writeTx = new TransactionTemplate(txManager);
        this.readTx = new TransactionTemplate(txManager);
        this.readTx.setReadOnly(true);
        this.readTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRED);
    }

    public boolean hasActiveSandboxWithReservation() {
        Integer count = readTx.execute(status -> jdbc.queryForObject(
                """
                SELECT count(*)
                FROM controlled_file_sandboxes s
                JOIN controlled_file_fixtures f ON f.sandbox_instance_id = s.sandbox_instance_id
                WHERE s.status = 'ACTIVE' AND f.reserved_execution_id IS NOT NULL
                """,
                Integer.class));
        return count != null && count > 0;
    }

    public ControlledFileSandboxResponse registerWorkerReady(WorkerReadyFrame ready) {
        return writeTx.execute(status -> {
            List<UUID> unreservedActive = jdbc.queryForList(
                    """
                    SELECT s.sandbox_instance_id
                    FROM controlled_file_sandboxes s
                    WHERE s.status = 'ACTIVE'
                      AND NOT EXISTS (
                          SELECT 1 FROM controlled_file_fixtures f
                          WHERE f.sandbox_instance_id = s.sandbox_instance_id
                            AND f.reserved_execution_id IS NOT NULL
                      )
                    """,
                    UUID.class);
            Instant now = Instant.now(clock);
            for (UUID oldId : unreservedActive) {
                if (!oldId.equals(ready.sandboxInstanceId())) {
                    jdbc.update(
                            "UPDATE controlled_file_sandboxes SET status = 'RETIRED', retired_reason = ?, retired_at = ? WHERE sandbox_instance_id = ?",
                            "SUPERSEDED_BY_NEW_WORKER", Timestamp.from(now), oldId);
                }
            }

            jdbc.update(
                    "INSERT INTO controlled_file_sandboxes (sandbox_instance_id, worker_instance_id, status, created_at) VALUES (?, ?, 'ACTIVE', ?) ON CONFLICT (sandbox_instance_id) DO NOTHING",
                    ready.sandboxInstanceId(), ready.workerInstanceId(), Timestamp.from(now));

            for (Map.Entry<String, FixtureSnapshot> entry : ready.fixtures().entrySet()) {
                jdbc.update(
                        """
                        INSERT INTO controlled_file_fixtures (sandbox_instance_id, fixture_id, current_revision, present, reserved_execution_id, updated_at)
                        VALUES (?, ?, ?, ?, NULL, ?)
                        ON CONFLICT (sandbox_instance_id, fixture_id) DO NOTHING
                        """,
                        ready.sandboxInstanceId(), entry.getKey(), entry.getValue().revision(),
                        entry.getValue().present(), Timestamp.from(now));
            }
            audit(null, "SYSTEM", "CONTROLLED_FILE_SANDBOX_INITIALIZED", "CONTROLLED_FILE_SANDBOX", ready.sandboxInstanceId(),
                    Map.of("sandboxInstanceId", ready.sandboxInstanceId().toString()));
            return loadSandbox(ready.sandboxInstanceId());
        });
    }

    public ControlledFileSandboxResponse getActiveSandbox() {
        return readTx.execute(status -> {
            List<UUID> ids = jdbc.queryForList(
                    """
                    SELECT sandbox_instance_id
                    FROM controlled_file_sandboxes
                    ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, created_at DESC
                    LIMIT 1
                    """,
                    UUID.class);
            if (ids.isEmpty()) {
                throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "SANDBOX_UNAVAILABLE",
                        "No controlled-file sandbox is currently registered.");
            }
            return loadSandbox(ids.getFirst());
        });
    }

    public ControlledFileRequestResponse propose(ProposeControlledFileRequest input, AgentPrincipal agent) {
        ControlledFileDomain.requireUuidV4(input.sandboxInstanceId(), "sandboxInstanceId");
        ControlledFileDomain.toOperation(input.action());
        String expectedFixtureId = ControlledFileDomain.toFixtureId(input.resourceId());
        String trimmedReason = input.reason().trim();
        if (trimmedReason.length() < 3) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Reason must contain at least 3 non-whitespace characters.");
        }

        if (agent.status() != AgentStatus.ACTIVE) {
            throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                    "Disabled agents cannot submit controlled-file proposals.");
        }

        return writeTx.execute(status -> {
            if (!hasPermission(agent.id(), input.action(), input.resourceId())) {
                throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "Agent lacks scoped permission for this controlled-file action.");
            }

            List<String> sandboxStatuses = jdbc.queryForList(
                    "SELECT status FROM controlled_file_sandboxes WHERE sandbox_instance_id = ? FOR UPDATE",
                    String.class, input.sandboxInstanceId());
            if (sandboxStatuses.isEmpty()) {
                throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "SANDBOX_NOT_FOUND",
                        "Controlled-file sandbox instance was not found.");
            }
            if (!"ACTIVE".equals(sandboxStatuses.getFirst())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "SANDBOX_RETIRED",
                        "Controlled-file sandbox has been retired.");
            }
            if (!workerClient.isAlive(input.sandboxInstanceId())) {
                throw new ControlledFileApiException(HttpStatus.SERVICE_UNAVAILABLE, "WORKER_UNAVAILABLE",
                        "Controlled-file Windows worker is not connected for this sandbox.");
            }

            FixtureRow fixture = lockFixture(input.sandboxInstanceId(), expectedFixtureId);
            if (!fixture.present()) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "FIXTURE_ABSENT",
                        "Controlled-file fixture is no longer present in this sandbox.");
            }
            if (fixture.reservedExecutionId() != null) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "FIXTURE_RESERVED",
                        "Controlled-file fixture already has an execution reservation in progress.");
            }
            if (fixture.currentRevision() != input.expectedRevision()) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "REVISION_MISMATCH",
                        "Expected fixture revision does not match authoritative sandbox revision.");
            }

            UUID requestId = UUID.randomUUID();
            Instant now = Instant.now(clock);
            Instant expiresAt = now.plusSeconds(properties.getApprovalTtlSeconds());
            String canonicalHash = ControlledFileDomain.computeProposalHash(
                    hasher, mapper, requestId, agent.id(), input.sandboxInstanceId(),
                    input.action(), input.resourceId(), expectedFixtureId, input.expectedRevision());

            jdbc.update(
                    """
                    INSERT INTO controlled_file_requests (
                        id, agent_id, sandbox_instance_id, action, resource_id, fixture_id,
                        expected_revision, reason, decision, status, canonical_hash,
                        created_at, expires_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HUMAN_APPROVAL', 'PENDING', ?, ?, ?)
                    """,
                    requestId, agent.id(), input.sandboxInstanceId(), input.action(), input.resourceId(),
                    expectedFixtureId, input.expectedRevision(), trimmedReason, canonicalHash,
                    Timestamp.from(now), Timestamp.from(expiresAt));

            Map<String, String> details = new LinkedHashMap<>();
            details.put("action", input.action());
            details.put("resourceId", input.resourceId());
            details.put("fixtureId", expectedFixtureId);
            details.put("sandboxInstanceId", input.sandboxInstanceId().toString());
            details.put("expectedRevision", String.valueOf(input.expectedRevision()));
            details.put("decision", "HUMAN_APPROVAL");
            audit(agent.id(), "AGENT", "CONTROLLED_FILE_REQUEST_CREATED", requestId, details);
            return loadRequestById(requestId);
        });
    }

    public ControlledFileRequestListResponse listPending(int page, int size, String search) {
        expireStalePendingRequests();
        return readTx.execute(status -> listRequests("PENDING", null, search, page, size));
    }

    public ControlledFileRequestListResponse listAll(String statusFilter, String actionFilter, String search, int page, int size) {
        expireStalePendingRequests();
        return readTx.execute(status -> listRequests(statusFilter, actionFilter, search, page, size));
    }

    public ControlledFileRequestResponse getById(UUID requestId, AgentPrincipal agentOrNull) {
        ControlledFileDomain.requireUuidV4(requestId, "requestId");
        expireStalePendingRequests();
        return readTx.execute(status -> {
            ControlledFileRequestResponse found = loadRequestById(requestId);
            if (agentOrNull != null && !found.agentId().equals(agentOrNull.id())) {
                throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "You are not allowed to inspect another agent's controlled-file request.");
            }
            return found;
        });
    }

    public ControlledFileRequestResponse decide(UUID requestId, ApprovalDecisionRequest input, UUID reviewerId) {
        ControlledFileDomain.requireUuidV4(requestId, "requestId");
        expireStalePendingRequests();

        return writeTx.execute(status -> {
            LockedRequestRow locked = lockRequest(requestId);
            if ("EXPIRED".equals(locked.status())) {
                throw new ControlledFileApiException(HttpStatus.GONE, "EXPIRED",
                        "Controlled-file approval window has expired.");
            }
            if (!"PENDING".equals(locked.status())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "CONFLICT",
                        "Controlled-file request is no longer awaiting a decision.");
            }
            Instant now = Instant.now(clock);
            if (!locked.expiresAt().isAfter(now)) {
                jdbc.update("UPDATE controlled_file_requests SET status = 'EXPIRED' WHERE id = ?", requestId);
                audit(null, "SYSTEM", "CONTROLLED_FILE_REQUEST_EXPIRED", requestId, Map.of("decision", "HUMAN_APPROVAL"));
                throw new ControlledFileApiException(HttpStatus.GONE, "EXPIRED",
                        "Controlled-file approval window has expired.");
            }

            boolean approve = input.decision() == ApprovalDecisionRequest.Decision.APPROVE;
            if (approve) {
                if (!"ACTIVE".equals(locked.agentStatus())) {
                    throw new ControlledFileApiException(HttpStatus.CONFLICT, "AGENT_DISABLED",
                            "Cannot approve a controlled-file request for a disabled agent.");
                }
                if (!hasPermission(locked.agentId(), locked.action(), locked.resourceId())) {
                    throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Agent no longer holds permission for this controlled-file action.");
                }
                String sandboxStatus = jdbc.queryForObject(
                        "SELECT status FROM controlled_file_sandboxes WHERE sandbox_instance_id = ?",
                        String.class, locked.sandboxInstanceId());
                if (!"ACTIVE".equals(sandboxStatus)) {
                    throw new ControlledFileApiException(HttpStatus.CONFLICT, "SANDBOX_RETIRED",
                            "Cannot approve a controlled-file request for a retired sandbox.");
                }
            }

            String nextStatus = approve ? "APPROVED" : "REJECTED";
            String approvedHash = approve ? locked.canonicalHash() : null;
            String eventType = approve ? "CONTROLLED_FILE_APPROVAL_GRANTED" : "CONTROLLED_FILE_APPROVAL_REJECTED";

            jdbc.update(
                    """
                    UPDATE controlled_file_requests
                    SET status = ?, approved_request_hash = ?, reviewer_id = ?, review_comment = ?, decided_at = ?
                    WHERE id = ?
                    """,
                    nextStatus, approvedHash, reviewerId, input.comment(), Timestamp.from(now), requestId);

            audit(reviewerId, "USER", eventType, requestId, Map.of(
                    "decision", input.decision().name(),
                    "action", locked.action(),
                    "resourceId", locked.resourceId(),
                    "fixtureId", locked.fixtureId(),
                    "sandboxInstanceId", locked.sandboxInstanceId().toString(),
                    "expectedRevision", String.valueOf(locked.expectedRevision()),
                    "comment", input.comment()));
            return loadRequestById(requestId);
        });
    }

    public ControlledFileRequestResponse claimAndDispatch(UUID requestId, AgentPrincipal agent) {
        ControlledFileDomain.requireUuidV4(requestId, "requestId");
        expireStalePendingRequests();

        ClaimCommitResult claim = claimAtomically(requestId, agent);
        if (claim.alreadyClaimedResponse() != null) {
            return claim.alreadyClaimedResponse();
        }

        // Dispatch strictly AFTER DB claim commit.
        ExecuteFrame frame = claim.executeFrame();
        if (!workerClient.isAlive(frame.sandboxInstanceId())) {
            return markUncertain(claim.executionId(), claim.requestId(), claim.sandboxInstanceId(),
                    claim.fixtureId(), claim.expectedRevision(), "WORKER_UNAVAILABLE", null, Instant.now(clock));
        }

        Optional<ReceiptFrame> maybeReceipt = workerClient.dispatchExecute(frame);
        if (maybeReceipt.isEmpty()) {
            return markUncertain(claim.executionId(), claim.requestId(), claim.sandboxInstanceId(),
                    claim.fixtureId(), claim.expectedRevision(), "RECEIPT_UNAVAILABLE", null, Instant.now(clock));
        }

        ReceiptFrame receipt = maybeReceipt.get();
        try {
            ControlledFileWorkerFrames.verifyReceiptMatchesClaim(
                    receipt, frame.executionId(), frame.requestId(), frame.approvedProposalHash(),
                    frame.sandboxInstanceId(), frame.operation(), frame.fixtureId(), frame.expectedRevision());
        } catch (ControlledFileWorkerFrames.ControlledFileWorkerProtocolException ex) {
            return markUncertain(claim.executionId(), claim.requestId(), claim.sandboxInstanceId(),
                    claim.fixtureId(), claim.expectedRevision(), "RECEIPT_MISMATCH", null, Instant.now(clock));
        }

        if ("UNCERTAIN".equals(receipt.outcome())) {
            return markUncertain(claim.executionId(), claim.requestId(), claim.sandboxInstanceId(),
                    claim.fixtureId(), claim.expectedRevision(), receipt.reasonCode(),
                    receipt.beforeRevision(), receipt.completedAt());
        }

        return applyVerifiedReceipt(claim.executionId(), receipt, false);
    }

    public ControlledFileRequestResponse reconcile(UUID executionId, UUID adminId) {
        ControlledFileDomain.requireUuidV4(executionId, "executionId");
        ExecutionRow exec = readTx.execute(status -> loadExecutionById(executionId));

        if ("EXECUTED".equals(exec.status()) || "FAILED".equals(exec.status())) {
            return readTx.execute(status -> loadRequestById(exec.requestId()));
        }

        if (!workerClient.isAlive(exec.sandboxInstanceId())) {
            throw new ControlledFileApiException(HttpStatus.CONFLICT, "WORKER_UNAVAILABLE",
                    "Original worker is offline. Retire the sandbox instead of asserting a manual revision.");
        }

        Optional<LookupReply> maybeReply = workerClient.lookupReceipt(
                ReceiptLookupFrame.of(exec.sandboxInstanceId(), executionId));
        if (maybeReply.isEmpty()) {
            throw new ControlledFileApiException(HttpStatus.CONFLICT, "EXECUTION_UNRESOLVED",
                    "Worker did not reply to receipt lookup; fixture reservation remains locked.");
        }

        LookupReply reply = maybeReply.get();
        if (!reply.isReceipt()) {
            throw new ControlledFileApiException(HttpStatus.CONFLICT, "EXECUTION_UNRESOLVED",
                    "Worker lookup returned " + reply.status().status() + "; fixture reservation remains locked.");
        }

        ReceiptFrame receipt = reply.receipt();
        try {
            ControlledFileWorkerFrames.verifyReceiptMatchesClaim(
                    receipt, exec.executionId(), exec.requestId(), exec.approvedProposalHash(),
                    exec.sandboxInstanceId(), exec.operation(), exec.fixtureId(), exec.expectedRevision());
        } catch (ControlledFileWorkerFrames.ControlledFileWorkerProtocolException ex) {
            throw new ControlledFileApiException(HttpStatus.CONFLICT, "RECEIPT_MISMATCH",
                    "Worker lookup returned a conflicting receipt; fixture remains locked for sandbox retirement.");
        }

        if ("UNCERTAIN".equals(receipt.outcome())) {
            markUncertain(exec.executionId(), exec.requestId(), exec.sandboxInstanceId(),
                    exec.fixtureId(), exec.expectedRevision(), receipt.reasonCode(),
                    receipt.beforeRevision(), receipt.completedAt());
            throw new ControlledFileApiException(HttpStatus.CONFLICT, "EXECUTION_UNRESOLVED",
                    "Worker confirmed outcome remains UNCERTAIN; fixture reservation remains locked.");
        }

        ControlledFileRequestResponse resolved = applyVerifiedReceipt(exec.executionId(), receipt, true);
        writeTx.executeWithoutResult(status -> audit(adminId, "USER", "CONTROLLED_FILE_EXECUTION_RECONCILED",
                exec.requestId(), Map.of(
                        "executionId", exec.executionId().toString(),
                        "sandboxInstanceId", exec.sandboxInstanceId().toString(),
                        "fixtureId", exec.fixtureId(),
                        "receiptOutcome", receipt.outcome(),
                        "reasonCode", receipt.reasonCode())));
        return resolved;
    }

    public ControlledFileSandboxResponse retireSandbox(UUID sandboxInstanceId, RetireSandboxRequest input, UUID adminId) {
        ControlledFileDomain.requireUuidV4(sandboxInstanceId, "sandboxInstanceId");
        String reason = input.reason().trim();
        if (reason.length() < 2) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Retirement reason must contain at least 2 characters.");
        }

        ControlledFileSandboxResponse retired = writeTx.execute(status -> {
            List<String> statuses = jdbc.queryForList(
                    "SELECT status FROM controlled_file_sandboxes WHERE sandbox_instance_id = ? FOR UPDATE",
                    String.class, sandboxInstanceId);
            if (statuses.isEmpty()) {
                throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "SANDBOX_NOT_FOUND",
                        "Controlled-file sandbox instance was not found.");
            }
            if ("ACTIVE".equals(statuses.getFirst())) {
                Instant now = Instant.now(clock);
                jdbc.update(
                        "UPDATE controlled_file_sandboxes SET status = 'RETIRED', retired_reason = ?, retired_by = ?, retired_at = ? WHERE sandbox_instance_id = ?",
                        reason, adminId, Timestamp.from(now), sandboxInstanceId);
                audit(adminId, "USER", "CONTROLLED_FILE_SANDBOX_RETIRED", "CONTROLLED_FILE_SANDBOX", sandboxInstanceId, Map.of(
                        "sandboxInstanceId", sandboxInstanceId.toString(),
                        "retiredReason", reason));
            }
            return loadSandbox(sandboxInstanceId);
        });

        workerClient.stopWorker(sandboxInstanceId);
        if (workerClient.isEnabled()) {
            workerClient.startNewWorker().ifPresent(this::registerWorkerReady);
        }
        return retired;
    }

    private ClaimCommitResult claimAtomically(UUID requestId, AgentPrincipal agent) {
        Optional<Boolean> expiredDuringCheck = Optional.empty();
        ClaimCommitResult result = writeTx.execute(status -> {
            LockedRequestRow req = lockRequest(requestId);
            if (!req.agentId().equals(agent.id())) {
                throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "Only the owning agent can claim controlled-file execution.");
            }
            if (!"ACTIVE".equals(req.agentStatus())) {
                throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "Disabled agents cannot claim execution.");
            }
            if (!hasPermission(agent.id(), req.action(), req.resourceId())) {
                throw new ControlledFileApiException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "Agent no longer holds permission for this controlled-file action.");
            }
            if ("EXPIRED".equals(req.status())) {
                throw new ControlledFileApiException(HttpStatus.GONE, "EXPIRED",
                        "Controlled-file approval window has expired.");
            }
            if (!"APPROVED".equals(req.status())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "CONFLICT",
                        "Controlled-file request is not in APPROVED state.");
            }

            Instant now = Instant.now(clock);
            if (!req.expiresAt().isAfter(now)) {
                return ClaimCommitResult.expired(req.id());
            }
            if (!"HUMAN_APPROVAL".equals(req.decision())
                    || req.reviewerId() == null
                    || req.approvedRequestHash() == null
                    || !req.canonicalHash().equals(req.approvedRequestHash())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "INTEGRITY_VIOLATION",
                        "Approved proposal integrity verification failed.");
            }

            String recomputedHash = ControlledFileDomain.computeProposalHash(
                    hasher, mapper, req.id(), req.agentId(), req.sandboxInstanceId(),
                    req.action(), req.resourceId(), req.fixtureId(), req.expectedRevision());
            if (!recomputedHash.equals(req.approvedRequestHash())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "INTEGRITY_VIOLATION",
                        "Stored request parameters no longer match approved proposal hash.");
            }

            List<String> sandboxStatuses = jdbc.queryForList(
                    "SELECT status FROM controlled_file_sandboxes WHERE sandbox_instance_id = ? FOR UPDATE",
                    String.class, req.sandboxInstanceId());
            if (sandboxStatuses.isEmpty() || !"ACTIVE".equals(sandboxStatuses.getFirst())) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "SANDBOX_RETIRED",
                        "Target controlled-file sandbox is not active.");
            }

            FixtureRow fixture = lockFixture(req.sandboxInstanceId(), req.fixtureId());
            if (fixture.reservedExecutionId() != null) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "FIXTURE_RESERVED",
                        "Fixture already has an active or unresolved execution reservation.");
            }
            if (!fixture.present()) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "FIXTURE_ABSENT",
                        "Fixture is no longer present in the sandbox.");
            }
            if (fixture.currentRevision() != req.expectedRevision()) {
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "REVISION_MISMATCH",
                        "Sandbox fixture revision advanced before execution claim.");
            }

            UUID executionId = UUID.randomUUID();
            Instant claimDeadline = now.plusSeconds(properties.getClaimTtlSeconds());
            if (claimDeadline.isAfter(req.expiresAt())) {
                claimDeadline = req.expiresAt();
            }
            String operation = ControlledFileDomain.toOperation(req.action());

            jdbc.update(
                    """
                    INSERT INTO controlled_file_executions (
                        execution_id, request_id, agent_id, sandbox_instance_id, operation, fixture_id,
                        expected_revision, approved_proposal_hash, claim_expires_at, status, claimed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'EXECUTING', ?)
                    """,
                    executionId, req.id(), req.agentId(), req.sandboxInstanceId(), operation, req.fixtureId(),
                    req.expectedRevision(), req.approvedRequestHash(), Timestamp.from(claimDeadline), Timestamp.from(now));

            jdbc.update("UPDATE controlled_file_requests SET status = 'EXECUTING' WHERE id = ?", req.id());
            jdbc.update(
                    "UPDATE controlled_file_fixtures SET reserved_execution_id = ?, updated_at = ? WHERE sandbox_instance_id = ? AND fixture_id = ?",
                    executionId, Timestamp.from(now), req.sandboxInstanceId(), req.fixtureId());

            audit(agent.id(), "AGENT", "CONTROLLED_FILE_EXECUTION_CLAIMED", req.id(), Map.of(
                    "executionId", executionId.toString(),
                    "action", req.action(),
                    "resourceId", req.resourceId(),
                    "fixtureId", req.fixtureId(),
                    "sandboxInstanceId", req.sandboxInstanceId().toString(),
                    "expectedRevision", String.valueOf(req.expectedRevision())));

            ExecuteFrame frame = ExecuteFrame.of(
                    executionId, req.id(), req.agentId(), req.approvedRequestHash(),
                    req.sandboxInstanceId(), operation, req.fixtureId(),
                    req.expectedRevision(), claimDeadline);
            return ClaimCommitResult.committed(executionId, req.id(), req.sandboxInstanceId(),
                    req.fixtureId(), req.expectedRevision(), frame);
        });

        if (result.expired()) {
            writeTx.executeWithoutResult(tx -> {
                int updated = jdbc.update(
                        "UPDATE controlled_file_requests SET status = 'EXPIRED' WHERE id = ? AND status = 'APPROVED'",
                        requestId);
                if (updated == 1) {
                    audit(null, "SYSTEM", "CONTROLLED_FILE_REQUEST_EXPIRED", requestId, Map.of("decision", "HUMAN_APPROVAL"));
                }
            });
            throw new ControlledFileApiException(HttpStatus.GONE, "EXPIRED",
                    "Controlled-file approval window expired before execution claim.");
        }
        return result;
    }

    private ControlledFileRequestResponse applyVerifiedReceipt(UUID executionId, ReceiptFrame receipt, boolean reconciled) {
        return writeTx.execute(status -> {
            ExecutionRow exec = loadExecutionById(executionId);
            if ("EXECUTED".equals(exec.status()) || "FAILED".equals(exec.status())) {
                if (receipt.outcome().equals(exec.receiptOutcome())) {
                    return loadRequestById(exec.requestId());
                }
                throw new ControlledFileApiException(HttpStatus.CONFLICT, "RECEIPT_CONFLICT",
                        "Conflicting receipt arrived after terminal state was already committed.");
            }

            Instant now = Instant.now(clock);
            boolean applied = "APPLIED".equals(receipt.outcome());
            String nextExecStatus = applied ? "EXECUTED" : "FAILED";
            String nextReqStatus = applied ? "EXECUTED" : "FAILED";

            jdbc.update(
                    """
                    UPDATE controlled_file_executions
                    SET status = ?, receipt_outcome = ?, before_revision = ?, after_revision = ?,
                        reason_code = ?, receipt_completed_at = ?, reconciled_at = COALESCE(?, reconciled_at)
                    WHERE execution_id = ? AND status IN ('EXECUTING', 'UNCERTAIN')
                    """,
                    nextExecStatus, receipt.outcome(), receipt.beforeRevision(), receipt.afterRevision(),
                    receipt.reasonCode(), Timestamp.from(receipt.completedAt()),
                    reconciled ? Timestamp.from(now) : null, executionId);

            jdbc.update("UPDATE controlled_file_requests SET status = ? WHERE id = ?", nextReqStatus, exec.requestId());

            if (applied) {
                boolean nextPresent = !"DELETE".equals(exec.operation());
                jdbc.update(
                        """
                        UPDATE controlled_file_fixtures
                        SET current_revision = ?, present = ?, reserved_execution_id = NULL, updated_at = ?
                        WHERE sandbox_instance_id = ? AND fixture_id = ? AND reserved_execution_id = ?
                        """,
                        receipt.afterRevision(), nextPresent, Timestamp.from(now),
                        exec.sandboxInstanceId(), exec.fixtureId(), executionId);
            } else {
                // Only NOT_APPLIED releases the fixture reservation while preserving revision.
                jdbc.update(
                        """
                        UPDATE controlled_file_fixtures
                        SET reserved_execution_id = NULL, updated_at = ?
                        WHERE sandbox_instance_id = ? AND fixture_id = ? AND reserved_execution_id = ?
                        """,
                        Timestamp.from(now), exec.sandboxInstanceId(), exec.fixtureId(), executionId);
            }

            String eventType = applied ? "CONTROLLED_FILE_EXECUTED" : "CONTROLLED_FILE_FAILED";
            Map<String, String> details = new LinkedHashMap<>();
            details.put("executionId", executionId.toString());
            details.put("sandboxInstanceId", exec.sandboxInstanceId().toString());
            details.put("fixtureId", exec.fixtureId());
            details.put("receiptOutcome", receipt.outcome());
            details.put("reasonCode", receipt.reasonCode());
            if (receipt.beforeRevision() != null) {
                details.put("beforeRevision", String.valueOf(receipt.beforeRevision()));
            }
            if (receipt.afterRevision() != null) {
                details.put("afterRevision", String.valueOf(receipt.afterRevision()));
            }
            audit(exec.agentId(), "SYSTEM", eventType, exec.requestId(), details);
            return loadRequestById(exec.requestId());
        });
    }

    private ControlledFileRequestResponse markUncertain(UUID executionId, UUID requestId, UUID sandboxInstanceId,
                                                        String fixtureId, int expectedRevision, String reasonCode,
                                                        Integer beforeRevision, Instant completedAt) {
        return writeTx.execute(status -> {
            jdbc.update(
                    """
                    UPDATE controlled_file_executions
                    SET status = 'UNCERTAIN', receipt_outcome = 'UNCERTAIN',
                        before_revision = COALESCE(before_revision, ?),
                        reason_code = ?, receipt_completed_at = COALESCE(receipt_completed_at, ?)
                    WHERE execution_id = ? AND status IN ('EXECUTING', 'UNCERTAIN')
                    """,
                    beforeRevision, reasonCode, Timestamp.from(completedAt), executionId);

            // Keep controlled_file_requests.status = 'EXECUTING' and controlled_file_fixtures.reserved_execution_id locked.
            Map<String, String> details = new LinkedHashMap<>();
            details.put("executionId", executionId.toString());
            details.put("sandboxInstanceId", sandboxInstanceId.toString());
            details.put("fixtureId", fixtureId);
            details.put("expectedRevision", String.valueOf(expectedRevision));
            details.put("receiptOutcome", "UNCERTAIN");
            details.put("reasonCode", reasonCode);
            audit(null, "SYSTEM", "CONTROLLED_FILE_EXECUTION_UNCERTAIN", requestId, details);
            return loadRequestById(requestId);
        });
    }

    private void expireStalePendingRequests() {
        writeTx.executeWithoutResult(status -> {
            Instant now = Instant.now(clock);
            List<UUID> expiredIds = jdbc.queryForList(
                    "UPDATE controlled_file_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ? RETURNING id",
                    UUID.class, Timestamp.from(now));
            for (UUID id : expiredIds) {
                audit(null, "SYSTEM", "CONTROLLED_FILE_REQUEST_EXPIRED", id, Map.of("decision", "HUMAN_APPROVAL"));
            }
        });
    }

    private boolean hasPermission(UUID agentId, String action, String resourceId) {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM agent_permissions WHERE agent_id = ? AND action = ? AND resource_id = ?",
                Integer.class, agentId, action, resourceId);
        return count != null && count > 0;
    }

    private ControlledFileSandboxResponse loadSandbox(UUID sandboxInstanceId) {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT sandbox_instance_id, status FROM controlled_file_sandboxes WHERE sandbox_instance_id = ?",
                sandboxInstanceId);
        String status = (String) row.get("status");
        List<FixtureStateResponse> fixtures = jdbc.query(
                """
                SELECT fixture_id, current_revision, present, reserved_execution_id
                FROM controlled_file_fixtures
                WHERE sandbox_instance_id = ?
                ORDER BY fixture_id ASC
                """,
                (rs, n) -> {
                    String fixtureId = rs.getString("fixture_id");
                    UUID reservedExec = rs.getObject("reserved_execution_id", UUID.class);
                    return new FixtureStateResponse(
                            fixtureId,
                            ControlledFileDomain.toResourceId(fixtureId),
                            rs.getBoolean("present"),
                            rs.getInt("current_revision"),
                            reservedExec != null,
                            reservedExec);
                },
                sandboxInstanceId);
        return new ControlledFileSandboxResponse(
                sandboxInstanceId,
                status,
                "ACTIVE".equals(status) && workerClient.isAlive(sandboxInstanceId),
                fixtures);
    }

    private ControlledFileRequestListResponse listRequests(String statusFilter, String actionFilter,
                                                           String search, int page, int size) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (statusFilter != null) {
            where.append(" AND r.status = ?");
            args.add(statusFilter);
        }
        if (actionFilter != null) {
            where.append(" AND r.action = ?");
            args.add(actionFilter);
        }
        if (search != null && !search.isBlank()) {
            where.append(" AND (position(lower(?) in lower(r.id::text)) > 0 OR position(lower(?) in lower(a.agent_code)) > 0 OR position(lower(?) in lower(a.name)) > 0 OR position(lower(?) in lower(r.resource_id)) > 0 OR position(lower(?) in lower(r.action)) > 0)");
            String term = search.toLowerCase(Locale.ROOT);
            for (int i = 0; i < 5; i++) {
                args.add(term);
            }
        }
        String countSql = "SELECT count(*) FROM controlled_file_requests r JOIN agents a ON a.id = r.agent_id" + where;
        Long total = jdbc.queryForObject(countSql, Long.class, args.toArray());
        args.add(size);
        args.add((long) page * size);
        List<ControlledFileRequestResponse> items = jdbc.query(
                BASE_SELECT + where + " ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?",
                this::mapRequestResponse, args.toArray());
        return new ControlledFileRequestListResponse(items, total == null ? 0 : total);
    }

    private ControlledFileRequestResponse loadRequestById(UUID requestId) {
        List<ControlledFileRequestResponse> list = jdbc.query(
                BASE_SELECT + " WHERE r.id = ?", this::mapRequestResponse, requestId);
        if (list.isEmpty()) {
            throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "NOT_FOUND",
                    "Controlled-file request was not found.");
        }
        return list.getFirst();
    }

    private LockedRequestRow lockRequest(UUID requestId) {
        List<LockedRequestRow> rows = jdbc.query(
                """
                SELECT r.id, r.agent_id, a.status AS agent_status, r.sandbox_instance_id,
                       r.action, r.resource_id, r.fixture_id, r.expected_revision,
                       r.decision, r.status, r.canonical_hash, r.approved_request_hash,
                       r.reviewer_id, r.expires_at
                FROM controlled_file_requests r
                JOIN agents a ON a.id = r.agent_id
                WHERE r.id = ?
                FOR UPDATE OF r
                """,
                (rs, rowNum) -> new LockedRequestRow(
                        rs.getObject("id", UUID.class),
                        rs.getObject("agent_id", UUID.class),
                        rs.getString("agent_status"),
                        rs.getObject("sandbox_instance_id", UUID.class),
                        rs.getString("action"),
                        rs.getString("resource_id"),
                        rs.getString("fixture_id"),
                        rs.getInt("expected_revision"),
                        rs.getString("decision"),
                        rs.getString("status"),
                        rs.getString("canonical_hash"),
                        rs.getString("approved_request_hash"),
                        rs.getObject("reviewer_id", UUID.class),
                        rs.getTimestamp("expires_at").toInstant()),
                requestId);
        if (rows.isEmpty()) {
            throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "NOT_FOUND",
                    "Controlled-file request was not found.");
        }
        return rows.getFirst();
    }

    private FixtureRow lockFixture(UUID sandboxInstanceId, String fixtureId) {
        List<FixtureRow> rows = jdbc.query(
                """
                SELECT current_revision, present, reserved_execution_id
                FROM controlled_file_fixtures
                WHERE sandbox_instance_id = ? AND fixture_id = ?
                FOR UPDATE
                """,
                (rs, rowNum) -> new FixtureRow(
                        rs.getInt("current_revision"),
                        rs.getBoolean("present"),
                        rs.getObject("reserved_execution_id", UUID.class)),
                sandboxInstanceId, fixtureId);
        if (rows.isEmpty()) {
            throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "FIXTURE_NOT_FOUND",
                    "Controlled-file fixture was not found in this sandbox.");
        }
        return rows.getFirst();
    }

    private ExecutionRow loadExecutionById(UUID executionId) {
        List<ExecutionRow> rows = jdbc.query(
                """
                SELECT execution_id, request_id, agent_id, sandbox_instance_id, operation,
                       fixture_id, expected_revision, approved_proposal_hash, status, receipt_outcome
                FROM controlled_file_executions
                WHERE execution_id = ?
                """,
                (rs, rowNum) -> new ExecutionRow(
                        rs.getObject("execution_id", UUID.class),
                        rs.getObject("request_id", UUID.class),
                        rs.getObject("agent_id", UUID.class),
                        rs.getObject("sandbox_instance_id", UUID.class),
                        rs.getString("operation"),
                        rs.getString("fixture_id"),
                        rs.getInt("expected_revision"),
                        rs.getString("approved_proposal_hash"),
                        rs.getString("status"),
                        rs.getString("receipt_outcome")),
                executionId);
        if (rows.isEmpty()) {
            throw new ControlledFileApiException(HttpStatus.NOT_FOUND, "NOT_FOUND",
                    "Controlled-file execution was not found.");
        }
        return rows.getFirst();
    }

    private ControlledFileRequestResponse mapRequestResponse(ResultSet rs, int row) throws SQLException {
        UUID execId = rs.getObject("execution_id", UUID.class);
        ControlledFileExecutionResponse execution = null;
        if (execId != null) {
            Timestamp completedTs = rs.getTimestamp("receipt_completed_at");
            Timestamp reconciledTs = rs.getTimestamp("reconciled_at");
            execution = new ControlledFileExecutionResponse(
                    execId,
                    rs.getString("exec_status"),
                    rs.getString("receipt_outcome"),
                    (Integer) rs.getObject("before_revision"),
                    (Integer) rs.getObject("after_revision"),
                    rs.getString("reason_code"),
                    rs.getTimestamp("claim_expires_at").toInstant(),
                    rs.getTimestamp("claimed_at").toInstant(),
                    completedTs == null ? null : completedTs.toInstant(),
                    reconciledTs == null ? null : reconciledTs.toInstant());
        }
        Timestamp decidedTs = rs.getTimestamp("decided_at");
        return new ControlledFileRequestResponse(
                rs.getObject("id", UUID.class),
                rs.getObject("agent_id", UUID.class),
                rs.getString("agent_code"),
                rs.getString("agent_name"),
                rs.getObject("sandbox_instance_id", UUID.class),
                rs.getString("action"),
                rs.getString("resource_id"),
                rs.getString("fixture_id"),
                rs.getInt("expected_revision"),
                rs.getString("reason"),
                rs.getString("decision"),
                rs.getString("status"),
                rs.getString("canonical_hash"),
                rs.getString("approved_request_hash"),
                rs.getString("review_comment"),
                rs.getTimestamp("created_at").toInstant(),
                decidedTs == null ? null : decidedTs.toInstant(),
                rs.getTimestamp("expires_at").toInstant(),
                execution);
    }

    private void audit(UUID actorId, String actorType, String eventType, UUID entityId, Map<String, String> details) {
        audit(actorId, actorType, eventType, "CONTROLLED_FILE", entityId, details);
    }

    private void audit(UUID actorId, String actorType, String eventType, String entityType, UUID entityId, Map<String, String> details) {
        try {
            jdbc.update(
                    "INSERT INTO audit_events (id, actor_id, actor_type, event_type, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)",
                    UUID.randomUUID(), actorId, actorType, eventType, entityType, entityId, mapper.writeValueAsString(details));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Could not record controlled-file audit event.", ex);
        }
    }

    private record LockedRequestRow(
            UUID id, UUID agentId, String agentStatus, UUID sandboxInstanceId,
            String action, String resourceId, String fixtureId, int expectedRevision,
            String decision, String status, String canonicalHash, String approvedRequestHash,
            UUID reviewerId, Instant expiresAt
    ) {
    }

    private record FixtureRow(int currentRevision, boolean present, UUID reservedExecutionId) {
    }

    private record ExecutionRow(
            UUID executionId, UUID requestId, UUID agentId, UUID sandboxInstanceId,
            String operation, String fixtureId, int expectedRevision, String approvedProposalHash,
            String status, String receiptOutcome
    ) {
    }

    private record ClaimCommitResult(
            boolean expired,
            UUID executionId,
            UUID requestId,
            UUID sandboxInstanceId,
            String fixtureId,
            int expectedRevision,
            ExecuteFrame executeFrame,
            ControlledFileRequestResponse alreadyClaimedResponse
    ) {
        static ClaimCommitResult expired(UUID requestId) {
            return new ClaimCommitResult(true, null, requestId, null, null, 0, null, null);
        }

        static ClaimCommitResult committed(UUID executionId, UUID requestId, UUID sandboxInstanceId,
                                           String fixtureId, int expectedRevision, ExecuteFrame frame) {
            return new ClaimCommitResult(false, executionId, requestId, sandboxInstanceId,
                    fixtureId, expectedRevision, frame, null);
        }
    }
}
