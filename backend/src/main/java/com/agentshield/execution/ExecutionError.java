package com.agentshield.execution;
public record ExecutionError(String code, String message, boolean retryable) { }
