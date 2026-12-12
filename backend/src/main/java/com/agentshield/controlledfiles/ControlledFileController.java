package com.agentshield.controlledfiles;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.common.web.QueryParameters;
import com.agentshield.controlledfiles.ControlledFileDtos.ClaimControlledFileRequest;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileRequestListResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileRequestResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ControlledFileSandboxResponse;
import com.agentshield.controlledfiles.ControlledFileDtos.ProposeControlledFileRequest;
import com.agentshield.controlledfiles.ControlledFileDtos.RetireSandboxRequest;
import com.agentshield.requests.ApprovalDecisionRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/controlled-files")
public class ControlledFileController {
    private static final Set<String> PENDING_PARAMS = Set.of("page", "size", "search");
    private static final Set<String> LIST_PARAMS = Set.of("page", "size", "status", "action", "search");

    private final ControlledFileService service;

    public ControlledFileController(ControlledFileService service) {
        this.service = service;
    }

    @GetMapping("/sandbox")
    public ControlledFileSandboxResponse sandbox(HttpServletRequest request) {
        QueryParameters.requireOnly(request, Set.of());
        return service.getActiveSandbox();
    }

    @PostMapping("/requests")
    @ResponseStatus(HttpStatus.CREATED)
    public ControlledFileRequestResponse propose(HttpServletRequest servletRequest,
                                                 @Valid @RequestBody ProposeControlledFileRequest body,
                                                 @AuthenticationPrincipal AgentPrincipal agent) {
        QueryParameters.requireOnly(servletRequest, Set.of());
        return service.propose(body, agent);
    }

    @GetMapping("/requests/pending")
    public ControlledFileRequestListResponse pending(HttpServletRequest request,
                                                     @RequestParam(defaultValue = "0") int page,
                                                     @RequestParam(defaultValue = "20") int size,
                                                     @RequestParam(defaultValue = "") String search) {
        QueryParameters.requireOnly(request, PENDING_PARAMS);
        if (page < 0 || size < 1 || size > 100 || search.length() > 100) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Query parameters are invalid.");
        }
        return service.listPending(page, size, search);
    }

    @GetMapping("/requests")
    public ControlledFileRequestListResponse list(HttpServletRequest request,
                                                  @RequestParam(defaultValue = "0") int page,
                                                  @RequestParam(defaultValue = "20") int size,
                                                  @RequestParam(required = false) String status,
                                                  @RequestParam(required = false) String action,
                                                  @RequestParam(defaultValue = "") String search) {
        QueryParameters.requireOnly(request, LIST_PARAMS);
        if (page < 0 || size < 1 || size > 100 || search.length() > 100) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Query parameters are invalid.");
        }
        if (status != null && !ControlledFileDomain.REQUEST_STATUSES.contains(status)) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Unsupported status filter.");
        }
        if (action != null) {
            ControlledFileDomain.toOperation(action);
        }
        return service.listAll(status, action, search, page, size);
    }

    @GetMapping("/requests/{requestId}")
    public ControlledFileRequestResponse getById(HttpServletRequest request,
                                                 @PathVariable UUID requestId,
                                                 @AuthenticationPrincipal Object principal) {
        QueryParameters.requireOnly(request, Set.of());
        AgentPrincipal agent = principal instanceof AgentPrincipal a ? a : null;
        return service.getById(requestId, agent);
    }

    @PostMapping("/approvals/{requestId}/decision")
    public ControlledFileRequestResponse decide(HttpServletRequest request,
                                                @PathVariable UUID requestId,
                                                @Valid @RequestBody ApprovalDecisionRequest body,
                                                @AuthenticationPrincipal Jwt reviewer) {
        QueryParameters.requireOnly(request, Set.of());
        return service.decide(requestId, body, UUID.fromString(reviewer.getSubject()));
    }

    @PostMapping("/executions/claim")
    public ControlledFileRequestResponse claim(HttpServletRequest request,
                                               @Valid @RequestBody ClaimControlledFileRequest body,
                                               @AuthenticationPrincipal AgentPrincipal agent) {
        QueryParameters.requireOnly(request, Set.of());
        return service.claimAndDispatch(body.requestId(), agent);
    }

    @PostMapping("/executions/{executionId}/reconcile")
    public ControlledFileRequestResponse reconcile(HttpServletRequest request,
                                                   @PathVariable UUID executionId,
                                                   @AuthenticationPrincipal Jwt admin) {
        QueryParameters.requireOnly(request, Set.of());
        if (request.getContentLengthLong() > 0) {
            throw new ControlledFileApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST",
                    "Reconciliation accepts no request body; trusted worker receipt lookup is required.");
        }
        return service.reconcile(executionId, UUID.fromString(admin.getSubject()));
    }

    @PostMapping("/sandboxes/{sandboxInstanceId}/retire")
    public ControlledFileSandboxResponse retireSandbox(HttpServletRequest request,
                                                       @PathVariable UUID sandboxInstanceId,
                                                       @Valid @RequestBody RetireSandboxRequest body,
                                                       @AuthenticationPrincipal Jwt admin) {
        QueryParameters.requireOnly(request, Set.of());
        return service.retireSandbox(sandboxInstanceId, body, UUID.fromString(admin.getSubject()));
    }
}
