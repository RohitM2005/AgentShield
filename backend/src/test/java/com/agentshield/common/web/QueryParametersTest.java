package com.agentshield.common.web;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class QueryParametersTest {
    @Test
    void allowsOnlyDeclaredSingleValueParameters() {
        var request = new MockHttpServletRequest();
        request.addParameter("page", "0");
        request.addParameter("size", "20");
        assertDoesNotThrow(() -> QueryParameters.requireOnly(request, Set.of("page", "size")));
    }

    @Test
    void rejectsUndeclaredAndRepeatedParameters() {
        var extra = new MockHttpServletRequest();
        extra.addParameter("unexpected", "x");
        assertEquals(400, assertThrows(ResponseStatusException.class,
                () -> QueryParameters.requireOnly(extra, Set.of())).getStatusCode().value());

        var repeated = new MockHttpServletRequest();
        repeated.addParameter("page", "0", "1");
        assertEquals(400, assertThrows(ResponseStatusException.class,
                () -> QueryParameters.requireOnly(repeated, Set.of("page"))).getStatusCode().value());
    }
}
