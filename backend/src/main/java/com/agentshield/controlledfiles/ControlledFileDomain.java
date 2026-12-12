package com.agentshield.controlledfiles;

import com.agentshield.execution.CanonicalRequestHasher;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpStatus;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

public final class ControlledFileDomain {
    public static final int PROTOCOL_VERSION = 1;
    public static final Set<String> FIXTURE_IDS = Set.of("report", "archive");
    public static final Set<String> OPERATIONS = Set.of("READ", "UPDATE", "DELETE");
    public static final Set<String> OUTCOMES = Set.of("APPLIED", "NOT_APPLIED", "UNCERTAIN");
    public static final Set<String> REQUEST_STATUSES = Set.of(
            "PENDING", "APPROVED", "REJECTED", "EXPIRED", "EXECUTING", "EXECUTED", "FAILED");
    public static final Pattern REASON_CODE_PATTERN = Pattern.compile("^[A-Z0-9_]{2,64}$");
    public static final Pattern SHA256_HEX_PATTERN = Pattern.compile("^[0-9a-f]{64}$");

    private static final Map<String, String> ACTION_TO_OPERATION = Map.of(
            "FILE_READ", "READ",
            "FILE_UPDATE", "UPDATE",
            "FILE_DELETE", "DELETE");

    private static final Map<String, String> RESOURCE_TO_FIXTURE = Map.of(
            "synthetic-file:report", "report",
            "synthetic-file:archive", "archive");

    private static final Map<String, String> FIXTURE_TO_RESOURCE = Map.of(
            "report", "synthetic-file:report",
            "archive", "synthetic-file:archive");

    private ControlledFileDomain() {
    }

    public static String toOperation(String action) {
        String op = ACTION_TO_OPERATION.get(action);
        if (op == null) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Unsupported controlled-file action.");
        }
        return op;
    }

    public static String toFixtureId(String resourceId) {
        String fixture = RESOURCE_TO_FIXTURE.get(resourceId);
        if (fixture == null) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Unsupported controlled-file resource.");
        }
        return fixture;
    }

    public static String toResourceId(String fixtureId) {
        String resource = FIXTURE_TO_RESOURCE.get(fixtureId);
        if (resource == null) {
            throw new IllegalArgumentException("Unknown controlled-file fixture: " + fixtureId);
        }
        return resource;
    }

    public static UUID requireUuidV4(UUID id, String label) {
        if (id == null || id.version() != 4) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    label + " must be a valid UUID v4.");
        }
        return id;
    }

    public static String computeProposalHash(CanonicalRequestHasher hasher, ObjectMapper mapper,
                                             UUID requestId, UUID agentId, UUID sandboxInstanceId,
                                             String action, String resourceId, String fixtureId,
                                             int expectedRevision) {
        ObjectNode node = mapper.createObjectNode();
        node.put("action", action);
        node.put("agentId", agentId.toString().toLowerCase());
        node.put("expectedRevision", expectedRevision);
        node.put("fixtureId", fixtureId);
        node.put("requestId", requestId.toString().toLowerCase());
        node.put("resourceId", resourceId);
        node.put("sandboxInstanceId", sandboxInstanceId.toString().toLowerCase());
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(hasher.canonical(node).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable.", impossible);
        }
    }
}
