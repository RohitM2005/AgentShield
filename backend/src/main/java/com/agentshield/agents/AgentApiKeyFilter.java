package com.agentshield.agents;

import com.agentshield.common.api.ApiError;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

@Component
public class AgentApiKeyFilter extends OncePerRequestFilter {
    private static final Pattern KEY_FORMAT = Pattern.compile("^[A-Za-z0-9_-]{43}$");
    private final JdbcTemplate jdbc;
    private final AgentKeyService keyService;
    private final ObjectMapper mapper;

    public AgentApiKeyFilter(JdbcTemplate jdbc, AgentKeyService keyService, ObjectMapper mapper) {
        this.jdbc = jdbc; this.keyService = keyService; this.mapper = mapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String supplied = request.getHeader("X-API-Key");
        if (supplied == null) { chain.doFilter(request, response); return; }
        if (supplied.length() != 43 || !KEY_FORMAT.matcher(supplied).matches()) { unauthorized(response); return; }

        List<AgentPrincipal> found = jdbc.query(
                "SELECT id, agent_code, name, status FROM agents WHERE api_key_hash = ?",
                (rs, row) -> new AgentPrincipal(rs.getObject("id", java.util.UUID.class), rs.getString("agent_code"), rs.getString("name"), AgentStatus.valueOf(rs.getString("status"))),
                keyService.hash(supplied));
        if (found.size() != 1) { unauthorized(response); return; }
        var authentication = new UsernamePasswordAuthenticationToken(found.getFirst(), null,
                List.of(new SimpleGrantedAuthority("ROLE_AGENT")));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        chain.doFilter(request, response);
    }

    private void unauthorized(HttpServletResponse response) throws IOException {
        SecurityContextHolder.clearContext();
        response.setStatus(401);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        mapper.writeValue(response.getOutputStream(), new ApiError("UNAUTHENTICATED", "Valid agent authentication is required.", null));
    }
}
