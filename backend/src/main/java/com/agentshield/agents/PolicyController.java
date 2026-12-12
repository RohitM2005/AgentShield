package com.agentshield.agents;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;
@RestController
@RequestMapping("/api/policies")
public class PolicyController {
    private final JdbcTemplate jdbc;
    public PolicyController(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    @GetMapping
    public PolicyListResponse list(HttpServletRequest request) {
        if (!request.getParameterMap().isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        List<PolicyResponse> items = jdbc.query("SELECT id, name, action_type, min_sensitivity, effect, enabled FROM policies ORDER BY name",
                (rs, row) -> new PolicyResponse(rs.getObject("id", java.util.UUID.class), rs.getString("name"),
                        rs.getString("action_type"), rs.getString("min_sensitivity"), rs.getString("effect"), rs.getBoolean("enabled")));
        return new PolicyListResponse(items, items.size());
    }
}
