package com.agentshield.execution;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
public record ExecutionRequest(@NotNull UUID requestId) { }
