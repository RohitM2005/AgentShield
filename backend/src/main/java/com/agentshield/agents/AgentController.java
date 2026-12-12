package com.agentshield.agents;

import jakarta.servlet.http.HttpServletRequest;
import com.agentshield.common.web.QueryParameters;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/agents")
public class AgentController {
    private static final Set<String> ALLOWED_QUERY = Set.of("page", "size", "status", "search");
    private final AgentService service;
    public AgentController(AgentService service) { this.service = service; }

    @PostMapping
    public ResponseEntity<CreateAgentResponse> create(HttpServletRequest servletRequest, @Valid @RequestBody CreateAgentRequest request,
                                                      @AuthenticationPrincipal Jwt jwt) {
        QueryParameters.requireOnly(servletRequest, Set.of());
        var created = service.create(request.name(), UUID.fromString(jwt.getSubject()));
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore())
                .header("Pragma", "no-cache").body(created);
    }

    @GetMapping
    public AgentListResponse list(HttpServletRequest request,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size,
                                  @RequestParam(required = false) AgentStatus status,
                                  @RequestParam(defaultValue = "") String search) {
        QueryParameters.requireOnly(request, ALLOWED_QUERY);
        if (page < 0 || size < 1 || size > 100 || search.length() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid query parameters.");
        }
        return service.list(page, size, status, search);
    }

    @PatchMapping("/{id}/status")
    public AgentResponse updateStatus(HttpServletRequest servletRequest, @PathVariable UUID id, @Valid @RequestBody UpdateAgentStatusRequest request,
                                     @AuthenticationPrincipal Jwt jwt) {
        QueryParameters.requireOnly(servletRequest, Set.of());
        return service.updateStatus(id, request.status(), UUID.fromString(jwt.getSubject()));
    }
}
