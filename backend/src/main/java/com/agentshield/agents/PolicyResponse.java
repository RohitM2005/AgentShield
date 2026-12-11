package com.agentshield.agents;
import java.util.UUID;
public record PolicyResponse(UUID id, String name, String actionType, String minSensitivity, String effect, boolean enabled) { }
