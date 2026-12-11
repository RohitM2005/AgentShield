package com.agentshield.requests;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.common.web.QueryParameters;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/requests")
public class RequestController {
    private static final Set<String> LIST_QUERY = Set.of("page", "size", "status", "decision", "search");
    private static final Set<String> PENDING_QUERY = Set.of("page", "size", "search");
    private final RequestService service;
    public RequestController(RequestService service) { this.service = service; }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public GovernanceRequestResponse submit(@Valid @RequestBody SubmitActionRequest input,
                                            HttpServletRequest request,
                                            @AuthenticationPrincipal AgentPrincipal agent) {
        QueryParameters.requireOnly(request, Set.of());
        return service.submit(input, agent);
    }

    @GetMapping("/{id}/status")
    public GovernanceRequestResponse ownStatus(HttpServletRequest request, @PathVariable UUID id, @AuthenticationPrincipal AgentPrincipal agent) {
        QueryParameters.requireOnly(request, Set.of());
        return service.ownStatus(id, agent.id());
    }

    @GetMapping
    public GovernanceRequestListResponse list(HttpServletRequest request,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size,
            @RequestParam(required=false) String status, @RequestParam(required=false) String decision,
            @RequestParam(defaultValue="") String search) {
        validateQuery(request, LIST_QUERY, page, size, search);
        return service.list(page, size, status, decision, search, false);
    }

    @GetMapping("/pending")
    public GovernanceRequestListResponse pending(HttpServletRequest request,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size,
            @RequestParam(defaultValue="") String search) {
        validateQuery(request, PENDING_QUERY, page, size, search);
        return service.list(page, size, "PENDING", null, search, true);
    }

    private void validateQuery(HttpServletRequest request, Set<String> allowed, int page, int size, String search) {
        QueryParameters.requireOnly(request, allowed);
        if (page < 0 || size < 1 || size > 100 || search.length() > 100) throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
