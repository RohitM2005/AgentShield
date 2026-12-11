package com.agentshield.common.api;

public record ApiError(String code, String message, String requestId) {
}
