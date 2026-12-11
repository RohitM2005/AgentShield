package com.agentshield.requests;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
public record SubmitActionRequest(@NotBlank @Size(max=64) String action, @NotBlank @Size(max=160) String resource,
                                  @NotNull JsonNode params, @NotBlank @Size(min=3,max=500) String reason) { }
