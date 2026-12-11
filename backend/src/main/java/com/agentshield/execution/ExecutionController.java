package com.agentshield.execution;

import com.agentshield.agents.AgentPrincipal;
import com.agentshield.common.web.QueryParameters;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/executions")
public class ExecutionController {
    private final ExecutionService service;
    public ExecutionController(ExecutionService service) { this.service=service; }
    @PostMapping
    public Object execute(HttpServletRequest servletRequest, @Valid @RequestBody ExecutionRequest request,@AuthenticationPrincipal AgentPrincipal agent) {
        QueryParameters.requireOnly(servletRequest, java.util.Set.of());
        return service.execute(request.requestId(),agent);
    }
}
