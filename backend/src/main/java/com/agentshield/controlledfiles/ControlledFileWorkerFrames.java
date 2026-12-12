package com.agentshield.controlledfiles;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.StreamReadFeature;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

public final class ControlledFileWorkerFrames {
    public static final int MAX_FRAME_BYTES = 16384;
    private static final Pattern UTC_TIMESTAMP = Pattern.compile(
            "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$");
    private static final ObjectMapper STRICT_MAPPER = createStrictMapper();

    private static final Set<String> WORKER_READY_FIELDS = Set.of(
            "type", "protocolVersion", "workerInstanceId", "sandboxInstanceId", "fixtures");
    private static final Set<String> FIXTURE_SNAPSHOT_FIELDS = Set.of("present", "revision");
    private static final Set<String> RECEIPT_FIELDS = Set.of(
            "type", "protocolVersion", "executionId", "requestId", "approvedProposalHash",
            "sandboxInstanceId", "operation", "fixtureId", "beforeRevision", "afterRevision",
            "outcome", "completedAt", "reasonCode");
    private static final Set<String> LOOKUP_STATUS_FIELDS = Set.of(
            "type", "protocolVersion", "sandboxInstanceId", "executionId", "status");

    private ControlledFileWorkerFrames() {
    }

    private static ObjectMapper createStrictMapper() {
        JsonFactory factory = JsonFactory.builder()
                .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
                .build();
        ObjectMapper mapper = new ObjectMapper(factory);
        mapper.registerModule(new JavaTimeModule());
        mapper.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        mapper.enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        return mapper;
    }

    public record FixtureSnapshot(boolean present, int revision) {
    }

    public record WorkerReadyFrame(
            String type,
            int protocolVersion,
            UUID workerInstanceId,
            UUID sandboxInstanceId,
            Map<String, FixtureSnapshot> fixtures
    ) {
    }

    public record ExecuteFrame(
            String type,
            int protocolVersion,
            UUID executionId,
            UUID requestId,
            UUID agentId,
            String approvedProposalHash,
            UUID sandboxInstanceId,
            String operation,
            String fixtureId,
            int expectedRevision,
            String expiresAt
    ) {
        public static ExecuteFrame of(UUID executionId, UUID requestId, UUID agentId,
                                      String approvedProposalHash, UUID sandboxInstanceId,
                                      String operation, String fixtureId, int expectedRevision,
                                      Instant expiresAt) {
            return new ExecuteFrame(
                    "execute",
                    ControlledFileDomain.PROTOCOL_VERSION,
                    executionId,
                    requestId,
                    agentId,
                    approvedProposalHash,
                    sandboxInstanceId,
                    operation,
                    fixtureId,
                    expectedRevision,
                    DateTimeFormatter.ISO_INSTANT.format(expiresAt));
        }
    }

    public record ReceiptFrame(
            String type,
            int protocolVersion,
            UUID executionId,
            UUID requestId,
            String approvedProposalHash,
            UUID sandboxInstanceId,
            String operation,
            String fixtureId,
            Integer beforeRevision,
            Integer afterRevision,
            String outcome,
            Instant completedAt,
            String reasonCode
    ) {
    }

    public record ReceiptLookupFrame(
            String type,
            int protocolVersion,
            UUID sandboxInstanceId,
            UUID executionId
    ) {
        public static ReceiptLookupFrame of(UUID sandboxInstanceId, UUID executionId) {
            return new ReceiptLookupFrame("receipt_lookup", ControlledFileDomain.PROTOCOL_VERSION,
                    sandboxInstanceId, executionId);
        }
    }

    public record LookupStatusFrame(
            String type,
            int protocolVersion,
            UUID sandboxInstanceId,
            UUID executionId,
            String status
    ) {
    }

    public record LookupReply(ReceiptFrame receipt, LookupStatusFrame status) {
        public boolean isReceipt() {
            return receipt != null;
        }
    }

    public static String encodeExecute(ExecuteFrame frame) {
        try {
            String json = STRICT_MAPPER.writeValueAsString(frame);
            if (json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > MAX_FRAME_BYTES) {
                throw new IllegalArgumentException("Worker execute frame exceeds maximum byte limit.");
            }
            return json;
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize worker execute frame.", ex);
        }
    }

    public static String encodeLookup(ReceiptLookupFrame frame) {
        try {
            String json = STRICT_MAPPER.writeValueAsString(frame);
            if (json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > MAX_FRAME_BYTES) {
                throw new IllegalArgumentException("Worker lookup frame exceeds maximum byte limit.");
            }
            return json;
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize worker lookup frame.", ex);
        }
    }

    public static WorkerReadyFrame parseWorkerReady(String line) {
        JsonNode root = parseObject(line);
        requireExactFields(root, WORKER_READY_FIELDS, "worker_ready");
        requireTextEquals(root, "type", "worker_ready");
        requireProtocolV1(root);
        UUID workerInstanceId = requireUuid(root, "workerInstanceId");
        UUID sandboxInstanceId = requireUuid(root, "sandboxInstanceId");

        JsonNode fixturesNode = root.get("fixtures");
        if (fixturesNode == null || !fixturesNode.isObject() || fixturesNode.size() != 2
                || !fixturesNode.has("report") || !fixturesNode.has("archive")) {
            throw new ControlledFileWorkerProtocolException("worker_ready must declare exact fixtures 'report' and 'archive'.");
        }
        Map<String, FixtureSnapshot> fixtures = new LinkedHashMap<>();
        for (String id : ControlledFileDomain.FIXTURE_IDS) {
            JsonNode entry = fixturesNode.get(id);
            requireExactFields(entry, FIXTURE_SNAPSHOT_FIELDS, "fixture");
            JsonNode presentNode = entry.get("present");
            if (presentNode == null || !presentNode.isBoolean()) {
                throw new ControlledFileWorkerProtocolException("Fixture present flag must be a boolean.");
            }
            int revision = requireNonNegativeInt(entry, "revision");
            fixtures.put(id, new FixtureSnapshot(presentNode.booleanValue(), revision));
        }
        return new WorkerReadyFrame("worker_ready", 1, workerInstanceId, sandboxInstanceId, Map.copyOf(fixtures));
    }

    public static ReceiptFrame parseReceipt(String line) {
        JsonNode root = parseObject(line);
        requireTextEquals(root, "type", "receipt");
        return parseReceiptNode(root);
    }

    public static LookupReply parseLookupReply(String line) {
        JsonNode root = parseObject(line);
        String type = requireText(root, "type");
        if ("receipt".equals(type)) {
            return new LookupReply(parseReceiptNode(root), null);
        }
        if ("lookup_status".equals(type)) {
            requireExactFields(root, LOOKUP_STATUS_FIELDS, "lookup_status");
            requireProtocolV1(root);
            UUID sandboxInstanceId = requireUuid(root, "sandboxInstanceId");
            UUID executionId = requireUuid(root, "executionId");
            String status = requireText(root, "status");
            if (!"IN_PROGRESS".equals(status) && !"UNKNOWN".equals(status)) {
                throw new ControlledFileWorkerProtocolException("Unsupported lookup_status value.");
            }
            return new LookupReply(null, new LookupStatusFrame("lookup_status", 1, sandboxInstanceId, executionId, status));
        }
        throw new ControlledFileWorkerProtocolException("Unexpected worker lookup reply type.");
    }

    public static void verifyReceiptMatchesClaim(ReceiptFrame receipt, UUID executionId, UUID requestId,
                                                String approvedProposalHash, UUID sandboxInstanceId,
                                                String operation, String fixtureId, int expectedRevision) {
        if (receipt == null) {
            throw new ControlledFileWorkerProtocolException("Receipt frame is missing.");
        }
        if (!executionId.equals(receipt.executionId())
                || !requestId.equals(receipt.requestId())
                || !approvedProposalHash.equals(receipt.approvedProposalHash())
                || !sandboxInstanceId.equals(receipt.sandboxInstanceId())
                || !operation.equals(receipt.operation())
                || !fixtureId.equals(receipt.fixtureId())) {
            throw new ControlledFileWorkerProtocolException("Receipt does not match committed claim parameters.");
        }
        if ("APPLIED".equals(receipt.outcome())) {
            if (receipt.beforeRevision() == null || receipt.afterRevision() == null
                    || receipt.beforeRevision() != expectedRevision) {
                throw new ControlledFileWorkerProtocolException("Applied receipt has invalid beforeRevision.");
            }
            int expectedAfter = "READ".equals(operation) ? expectedRevision : expectedRevision + 1;
            if (receipt.afterRevision() != expectedAfter) {
                throw new ControlledFileWorkerProtocolException("Applied receipt has invalid afterRevision.");
            }
        } else if ("NOT_APPLIED".equals(receipt.outcome())) {
            if (receipt.beforeRevision() != null && receipt.beforeRevision() != expectedRevision) {
                throw new ControlledFileWorkerProtocolException("NOT_APPLIED receipt has mismatched beforeRevision.");
            }
            if (receipt.afterRevision() != null && receipt.afterRevision() != expectedRevision) {
                throw new ControlledFileWorkerProtocolException("NOT_APPLIED receipt indicates unexpected revision change.");
            }
        }
    }

    private static ReceiptFrame parseReceiptNode(JsonNode root) {
        requireExactFields(root, RECEIPT_FIELDS, "receipt");
        requireProtocolV1(root);
        UUID executionId = requireUuid(root, "executionId");
        UUID requestId = requireUuid(root, "requestId");
        String hash = requireText(root, "approvedProposalHash");
        if (!ControlledFileDomain.SHA256_HEX_PATTERN.matcher(hash).matches()) {
            throw new ControlledFileWorkerProtocolException("Receipt approvedProposalHash must be lowercase 64-hex SHA-256.");
        }
        UUID sandboxInstanceId = requireUuid(root, "sandboxInstanceId");
        String operation = requireText(root, "operation");
        if (!ControlledFileDomain.OPERATIONS.contains(operation)) {
            throw new ControlledFileWorkerProtocolException("Invalid receipt operation.");
        }
        String fixtureId = requireText(root, "fixtureId");
        if (!ControlledFileDomain.FIXTURE_IDS.contains(fixtureId)) {
            throw new ControlledFileWorkerProtocolException("Invalid receipt fixtureId.");
        }
        Integer beforeRev = optionalNonNegativeInt(root, "beforeRevision");
        Integer afterRev = optionalNonNegativeInt(root, "afterRevision");
        String outcome = requireText(root, "outcome");
        if (!ControlledFileDomain.OUTCOMES.contains(outcome)) {
            throw new ControlledFileWorkerProtocolException("Invalid receipt outcome.");
        }
        Instant completedAt = requireUtcInstant(root, "completedAt");
        String reasonCode = requireText(root, "reasonCode");
        if (!ControlledFileDomain.REASON_CODE_PATTERN.matcher(reasonCode).matches()) {
            throw new ControlledFileWorkerProtocolException("Invalid receipt reasonCode.");
        }
        return new ReceiptFrame("receipt", 1, executionId, requestId, hash, sandboxInstanceId,
                operation, fixtureId, beforeRev, afterRev, outcome, completedAt, reasonCode);
    }

    private static JsonNode parseObject(String line) {
        if (line == null || line.isBlank()
                || line.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > MAX_FRAME_BYTES) {
            throw new ControlledFileWorkerProtocolException("Worker frame is empty or exceeds size limit.");
        }
        try {
            JsonNode node = STRICT_MAPPER.readTree(line);
            if (node == null || !node.isObject()) {
                throw new ControlledFileWorkerProtocolException("Worker frame must be a JSON object.");
            }
            return node;
        } catch (JsonProcessingException ex) {
            throw new ControlledFileWorkerProtocolException("Worker frame contains invalid JSON.", ex);
        }
    }

    private static void requireExactFields(JsonNode node, Set<String> expected, String label) {
        if (node == null || !node.isObject() || node.size() != expected.size()) {
            throw new ControlledFileWorkerProtocolException("Unexpected field count in " + label + " frame.");
        }
        for (String key : expected) {
            if (!node.has(key)) {
                throw new ControlledFileWorkerProtocolException("Missing field '" + key + "' in " + label + " frame.");
            }
        }
    }

    private static void requireProtocolV1(JsonNode root) {
        JsonNode version = root.get("protocolVersion");
        if (version == null || !version.isIntegralNumber() || version.isBoolean() || version.intValue() != 1) {
            throw new ControlledFileWorkerProtocolException("Unsupported worker protocolVersion.");
        }
    }

    private static void requireTextEquals(JsonNode root, String field, String expected) {
        if (!expected.equals(requireText(root, field))) {
            throw new ControlledFileWorkerProtocolException("Unexpected '" + field + "' value.");
        }
    }

    private static String requireText(JsonNode root, String field) {
        JsonNode value = root.get(field);
        if (value == null || !value.isTextual()) {
            throw new ControlledFileWorkerProtocolException("Field '" + field + "' must be a string.");
        }
        return value.textValue();
    }

    private static UUID requireUuid(JsonNode root, String field) {
        try {
            return UUID.fromString(requireText(root, field));
        } catch (IllegalArgumentException ex) {
            throw new ControlledFileWorkerProtocolException("Field '" + field + "' must be a valid UUID.", ex);
        }
    }

    private static int requireNonNegativeInt(JsonNode root, String field) {
        JsonNode node = root.get(field);
        if (node == null || !node.isIntegralNumber() || node.isBoolean() || !node.canConvertToInt() || node.intValue() < 0) {
            throw new ControlledFileWorkerProtocolException("Field '" + field + "' must be a non-negative integer.");
        }
        return node.intValue();
    }

    private static Integer optionalNonNegativeInt(JsonNode root, String field) {
        JsonNode node = root.get(field);
        if (node == null || node.isNull()) {
            return null;
        }
        return requireNonNegativeInt(root, field);
    }

    private static Instant requireUtcInstant(JsonNode root, String field) {
        String text = requireText(root, field);
        if (!UTC_TIMESTAMP.matcher(text).matches()) {
            throw new ControlledFileWorkerProtocolException("Timestamp '" + field + "' must be UTC ISO-8601.");
        }
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException ex) {
            throw new ControlledFileWorkerProtocolException("Invalid timestamp '" + field + "'.", ex);
        }
    }

    public static class ControlledFileWorkerProtocolException extends RuntimeException {
        public ControlledFileWorkerProtocolException(String message) {
            super(message);
        }

        public ControlledFileWorkerProtocolException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
