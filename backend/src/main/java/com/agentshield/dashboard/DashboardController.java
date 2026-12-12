package com.agentshield.dashboard;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {
    private final DashboardService service;
    public DashboardController(DashboardService service){this.service=service;}
    @GetMapping("/stats")
    public DashboardStatsResponse stats(HttpServletRequest request){
        if(!request.getParameterMap().isEmpty())throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return service.stats();
    }
}
