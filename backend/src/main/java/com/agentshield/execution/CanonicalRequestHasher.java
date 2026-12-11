package com.agentshield.execution;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Component
public class CanonicalRequestHasher {
    private final ObjectMapper mapper;

    public CanonicalRequestHasher(ObjectMapper mapper) { this.mapper = mapper; }

    public String hash(UUID requestId, UUID agentId, String action, String resource, JsonNode params) {
        ObjectNode value = mapper.createObjectNode();
        value.put("requestId", requestId.toString().toLowerCase());
        value.put("agentId", agentId.toString().toLowerCase());
        value.put("action", action);
        value.put("resource", resource);
        value.set("params", params);
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(canonical(value).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable.", impossible);
        }
    }

    public String canonical(JsonNode value) {
        StringBuilder output = new StringBuilder();
        append(value, output);
        return output.toString();
    }

    private void append(JsonNode value, StringBuilder output) {
        if (value.isObject()) {
            output.append('{');
            List<Map.Entry<String, JsonNode>> fields = new ArrayList<>();
            value.fields().forEachRemaining(fields::add);
            fields.sort(Map.Entry.comparingByKey(Comparator.naturalOrder()));
            for (int i = 0; i < fields.size(); i++) {
                if (i > 0) output.append(',');
                appendString(fields.get(i).getKey(), output);
                output.append(':');
                append(fields.get(i).getValue(), output);
            }
            output.append('}');
        } else if (value.isArray()) {
            output.append('[');
            Iterator<JsonNode> items = value.elements();
            boolean first = true;
            while (items.hasNext()) {
                if (!first) output.append(',');
                append(items.next(), output);
                first = false;
            }
            output.append(']');
        } else if (value.isTextual()) {
            appendString(value.textValue(), output);
        } else if (value.isIntegralNumber()) {
            output.append(value.bigIntegerValue());
        } else if (value.isBoolean()) {
            output.append(value.booleanValue());
        } else if (value.isNull()) {
            output.append("null");
        } else {
            throw new IllegalArgumentException("Request contains a value that cannot be canonically hashed.");
        }
    }

    private void appendString(String value, StringBuilder output) {
        output.append('"');
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (Character.isHighSurrogate(ch)) {
                if (i + 1 >= value.length() || !Character.isLowSurrogate(value.charAt(i + 1))) {
                    throw new IllegalArgumentException("Request contains invalid Unicode.");
                }
                output.append(ch).append(value.charAt(++i));
            } else if (Character.isLowSurrogate(ch)) {
                throw new IllegalArgumentException("Request contains invalid Unicode.");
            } else {
                switch (ch) {
                    case '"' -> output.append("\\\"");
                    case '\\' -> output.append("\\\\");
                    case '\b' -> output.append("\\b");
                    case '\t' -> output.append("\\t");
                    case '\n' -> output.append("\\n");
                    case '\f' -> output.append("\\f");
                    case '\r' -> output.append("\\r");
                    default -> {
                        if (ch <= 0x1f) output.append(String.format("\\u%04x", (int) ch));
                        else output.append(ch);
                    }
                }
            }
        }
        output.append('"');
    }
}
