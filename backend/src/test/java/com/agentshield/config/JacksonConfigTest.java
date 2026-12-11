package com.agentshield.config;

import com.agentshield.auth.LoginRequest;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;
import com.fasterxml.jackson.core.JsonParseException;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;

import static org.junit.jupiter.api.Assertions.assertThrows;

class JacksonConfigTest {
    private final ObjectMapper mapper;

    JacksonConfigTest() {
        Jackson2ObjectMapperBuilder builder = new Jackson2ObjectMapperBuilder();
        new JacksonConfig().rejectDuplicateJsonFields().customize(builder);
        mapper = builder.build();
    }

    @Test
    void rejectsUnexpectedRequestFields() {
        assertThrows(UnrecognizedPropertyException.class, () -> mapper.readValue(
                "{\"email\":\"admin@example.test\",\"password\":\"correct-horse-battery\",\"role\":\"ADMIN\"}",
                LoginRequest.class));
    }

    @Test
    void rejectsDuplicateJsonFields() {
        assertThrows(JsonParseException.class, () -> mapper.readValue(
                "{\"email\":\"first@example.test\",\"email\":\"second@example.test\",\"password\":\"correct-horse-battery\"}",
                LoginRequest.class));
    }
}
