package com.agentshield.execution;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

class CanonicalRequestHasherTest {
    private final ObjectMapper mapper=new ObjectMapper();
    private final CanonicalRequestHasher hasher=new CanonicalRequestHasher(mapper);
    private final UUID agentId=UUID.fromString("22222222-2222-4222-8222-222222222222");
    private final UUID requestId=UUID.fromString("33333333-3333-4333-8333-333333333333");

    @Test
    void matchesContractReadCustomersVector() throws Exception {
        var params=mapper.readTree("{\"fields\":[\"segment\",\"name\"],\"filter\":\"ACTIVE\",\"limit\":2}");
        assertEquals("9b1ae831e668e6ccea3f310ce8fbf418fcc9395da86dbac4aa8345f734cb0cd2",
                hasher.hash(requestId,agentId,"READ_CUSTOMERS","customers-db",params));
    }

    @Test
    void matchesContractUnicodeAndQuoteVector() throws Exception {
        var params=mapper.readTree("{\"reportId\":\"Q4-2026\",\"section\":\"totals\",\"summary\":\"Café \\\"A\\\"\"}");
        assertEquals("13b7b25294d09726c56805307f32eb93c8f6592c4920daa5fa04296cba010b30",
                hasher.hash(requestId,agentId,"UPDATE_REPORT","quarterly-report",params));
    }

    @Test
    void objectMemberOrderDoesNotChangeCanonicalHash() throws Exception {
        var first=mapper.readTree("{\"filter\":\"ACTIVE\",\"limit\":2}");
        var second=mapper.readTree("{\"limit\":2,\"filter\":\"ACTIVE\"}");
        assertEquals(hasher.hash(requestId,agentId,"READ_CUSTOMERS","customers-db",first),
                hasher.hash(requestId,agentId,"READ_CUSTOMERS","customers-db",second));
    }
}
