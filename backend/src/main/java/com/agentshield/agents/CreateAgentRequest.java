package com.agentshield.agents;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
public record CreateAgentRequest(@NotBlank @Size(min = 2, max = 80) String name) { }
