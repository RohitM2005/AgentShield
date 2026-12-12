package com.agentshield.auth;

import java.time.Instant;

public record LoginResponse(String token, Instant expiresAt, AuthenticatedUser user) {
}
