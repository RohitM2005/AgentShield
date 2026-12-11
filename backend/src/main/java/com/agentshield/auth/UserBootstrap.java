package com.agentshield.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.Locale;
import java.util.UUID;

@Component
public class UserBootstrap implements ApplicationRunner {

    private static final UUID ADMIN_ID = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID APPROVER_ID = UUID.fromString("11111111-1111-4111-8111-111111111112");

    private final UserAccountRepository users;
    private final PasswordEncoder passwordEncoder;
    private final String adminEmail;
    private final String adminPassword;
    private final String approverEmail;
    private final String approverPassword;

    public UserBootstrap(UserAccountRepository users, PasswordEncoder passwordEncoder,
                         @Value("${agentshield.bootstrap.admin.email:}") String adminEmail,
                         @Value("${agentshield.bootstrap.admin.password:}") String adminPassword,
                         @Value("${agentshield.bootstrap.approver.email:}") String approverEmail,
                         @Value("${agentshield.bootstrap.approver.password:}") String approverPassword) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
        this.approverEmail = approverEmail;
        this.approverPassword = approverPassword;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        ensureAccount(ADMIN_ID, adminEmail, adminPassword, UserRole.ADMIN);
        ensureAccount(APPROVER_ID, approverEmail, approverPassword, UserRole.APPROVER);
    }

    private void ensureAccount(UUID id, String configuredEmail, String configuredPassword, UserRole role) {
        boolean hasEmail = StringUtils.hasText(configuredEmail);
        boolean hasPassword = StringUtils.hasText(configuredPassword);
        if (!hasEmail && !hasPassword) {
            if (!users.existsByRole(role)) {
                throw new IllegalStateException("Set bootstrap credentials for the initial " + role + " account.");
            }
            return;
        }
        if (!hasEmail || !hasPassword) {
            throw new IllegalStateException("Both bootstrap email and password are required for " + role + ".");
        }

        String email = configuredEmail.trim().toLowerCase(Locale.ROOT);
        if (email.length() > 120 || !email.contains("@") || configuredPassword.length() < 16
                || configuredPassword.length() > 128) {
            throw new IllegalStateException("Bootstrap credentials are invalid for " + role + ".");
        }

        UserAccount existing = users.findByEmailIgnoreCase(email).orElse(null);
        if (existing != null) {
            if (existing.getRole() != role || !existing.isEnabled()) {
                throw new IllegalStateException("Configured bootstrap account does not match its expected role.");
            }
            return;
        }
        if (users.existsByRole(role)) {
            throw new IllegalStateException("A " + role + " account already exists; refusing to add a second bootstrap account.");
        }
        users.save(new UserAccount(id, email, role, passwordEncoder.encode(configuredPassword)));
    }
}
