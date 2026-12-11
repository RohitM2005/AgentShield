package com.agentshield.requests;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ApprovalDecisionRequest(@NotNull Decision decision, @NotBlank @Size(min = 2, max = 500) String comment) {
    public enum Decision { APPROVE, REJECT }
}
