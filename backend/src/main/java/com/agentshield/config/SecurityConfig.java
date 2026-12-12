package com.agentshield.config;

import com.agentshield.agents.AgentApiKeyFilter;
import com.agentshield.common.api.ApiError;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;

import java.io.IOException;

@Configuration
public class SecurityConfig {

    @Bean
    SecurityFilterChain apiSecurityFilterChain(HttpSecurity http,
                                               AuthenticationEntryPoint apiAuthenticationEntryPoint,
                                               AccessDeniedHandler apiAccessDeniedHandler,
                                               JwtAuthenticationConverter jwtAuthenticationConverter,
                                               AgentApiKeyFilter agentApiKeyFilter) throws Exception {
        return http
                .csrf(csrf -> csrf.disable())
                .cors(Customizer.withDefaults())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint(apiAuthenticationEntryPoint)
                        .accessDeniedHandler(apiAccessDeniedHandler))
                .authorizeHttpRequests(requests -> requests
                        .requestMatchers(HttpMethod.OPTIONS, "/api/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/login").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/requests").hasRole("AGENT")
                        .requestMatchers(HttpMethod.GET, "/api/requests/*/status").hasRole("AGENT")
                        .requestMatchers(HttpMethod.POST, "/api/executions").hasRole("AGENT")
                        .requestMatchers(HttpMethod.GET, "/api/requests/pending").hasAnyRole("ADMIN", "APPROVER")
                        .requestMatchers(HttpMethod.GET, "/api/requests").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/policies").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/audit").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/dashboard/stats").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/controlled-files/sandbox").hasAnyRole("AGENT", "ADMIN", "APPROVER")
                        .requestMatchers(HttpMethod.POST, "/api/controlled-files/requests").hasRole("AGENT")
                        .requestMatchers(HttpMethod.GET, "/api/controlled-files/requests/pending").hasAnyRole("ADMIN", "APPROVER")
                        .requestMatchers(HttpMethod.GET, "/api/controlled-files/requests").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/controlled-files/requests/*").hasAnyRole("AGENT", "ADMIN", "APPROVER")
                        .requestMatchers(HttpMethod.POST, "/api/controlled-files/approvals/*/decision").hasAnyRole("ADMIN", "APPROVER")
                        .requestMatchers(HttpMethod.POST, "/api/controlled-files/executions/claim").hasRole("AGENT")
                        .requestMatchers(HttpMethod.POST, "/api/controlled-files/executions/*/reconcile").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/controlled-files/sandboxes/*/retire").hasRole("ADMIN")
                        .requestMatchers("/api/approvals/**").hasAnyRole("ADMIN", "APPROVER")
                        .requestMatchers("/api/agents/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthenticationConverter))
                        .authenticationEntryPoint(apiAuthenticationEntryPoint))
                .addFilterBefore(agentApiKeyFilter, BearerTokenAuthenticationFilter.class)
                .build();
    }

    @Bean
    FilterRegistrationBean<AgentApiKeyFilter> disableContainerRegistration(AgentApiKeyFilter filter) {
        FilterRegistrationBean<AgentApiKeyFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName("roles");
        roles.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);
        return converter;
    }

    @Bean
    AuthenticationEntryPoint apiAuthenticationEntryPoint(ObjectMapper objectMapper) {
        return (request, response, exception) -> writeError(
                objectMapper, response, 401, "UNAUTHENTICATED", "Authentication is required.");
    }

    @Bean
    AccessDeniedHandler apiAccessDeniedHandler(ObjectMapper objectMapper) {
        return (request, response, exception) -> writeError(
                objectMapper, response, 403, "FORBIDDEN", "You are not allowed to perform this action.");
    }

    private static void writeError(ObjectMapper objectMapper, jakarta.servlet.http.HttpServletResponse response,
                                   int status, String code, String message) throws IOException {
        response.setStatus(status);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader(HttpHeaders.PRAGMA, "no-cache");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        objectMapper.writeValue(response.getOutputStream(), new ApiError(code, message, null));
    }
}
