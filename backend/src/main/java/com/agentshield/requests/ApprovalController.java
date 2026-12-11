package com.agentshield.requests;

import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import com.agentshield.common.web.QueryParameters;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/approvals")
public class ApprovalController {
    private final RequestService service;

    public ApprovalController(RequestService service) { this.service = service; }

    @PostMapping("/{requestId}/decision")
    public GovernanceRequestResponse decide(HttpServletRequest request, @PathVariable UUID requestId,
                                            @Valid @RequestBody ApprovalDecisionRequest input,
                                            @AuthenticationPrincipal Jwt reviewer) {
        QueryParameters.requireOnly(request, java.util.Set.of());
        return service.decide(requestId, input, UUID.fromString(reviewer.getSubject()));
    }
}
