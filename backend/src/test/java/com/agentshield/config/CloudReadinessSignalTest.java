package com.agentshield.config;

import com.agentshield.auth.BcryptSha256PasswordEncoder;
import com.agentshield.auth.UserAccount;
import com.agentshield.auth.UserAccountRepository;
import com.agentshield.auth.UserBootstrap;
import com.agentshield.auth.UserRole;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;

import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CloudReadinessSignalTest {
    @TempDir
    Path runtime;
    private Path signal;
    private final List<UserRole> savedRoles = new ArrayList<>();
    private boolean committed;

    @BeforeEach
    void configureSignalPath() {
        signal = runtime.resolve("spring.ready");
    }

    @Test
    void publishesOnlyAfterBootstrapCommitsBothRoles() {
        try (var context = application(false).run()) {
            assertThat(committed).isTrue();
            assertThat(signal).isEmptyFile();
        }
    }

    @Test
    void leavesSignalAbsentWhenBootstrapCommitFails() {
        assertThatThrownBy(() -> application(true).run())
                .isInstanceOf(TransactionSystemException.class)
                .hasMessage("Test bootstrap commit failed.");
        assertThat(committed).isFalse();
        assertThat(signal).doesNotExist();
    }

    private SpringApplication application(boolean failCommit) {
        var application = new SpringApplication(CloudReadinessSignal.class, Transactions.class);
        application.setWebApplicationType(WebApplicationType.NONE);
        application.setDefaultProperties(Map.of("agentshield.cloud.ready-file", signal.toString()));
        application.addInitializers(context -> {
            var beans = (AnnotationConfigApplicationContext) context;
            beans.registerBean("transactionManager", AbstractPlatformTransactionManager.class, () -> transactions(failCommit));
            beans.registerBean(UserBootstrap.class, () -> new UserBootstrap(repository(), new BcryptSha256PasswordEncoder(),
                    "admin@example.invalid", "test-only-admin-passphrase",
                    "approver@example.invalid", "test-only-approver-passphrase"));
        });
        return application;
    }

    @EnableTransactionManagement
    static class Transactions {}

    private AbstractPlatformTransactionManager transactions(boolean failCommit) {
        return new AbstractPlatformTransactionManager() {
            @Override
            protected Object doGetTransaction() {
                return new Object();
            }

            @Override
            protected void doBegin(Object transaction, TransactionDefinition definition) {
                assertThat(signal).doesNotExist();
            }

            @Override
            protected void doCommit(DefaultTransactionStatus status) {
                assertThat(signal).doesNotExist();
                assertThat(savedRoles).containsExactly(UserRole.ADMIN, UserRole.APPROVER);
                if (failCommit) {
                    throw new TransactionSystemException("Test bootstrap commit failed.");
                }
                committed = true;
            }

            @Override
            protected void doRollback(DefaultTransactionStatus status) {
                assertThat(signal).doesNotExist();
            }
        };
    }

    private UserAccountRepository repository() {
        return (UserAccountRepository) Proxy.newProxyInstance(UserAccountRepository.class.getClassLoader(),
                new Class<?>[]{UserAccountRepository.class}, (proxy, method, args) -> switch (method.getName()) {
                    case "findByEmailIgnoreCase" -> Optional.empty();
                    case "existsByRole" -> false;
                    case "save" -> {
                        assertThat(signal).doesNotExist();
                        var account = (UserAccount) args[0];
                        savedRoles.add(account.getRole());
                        yield account;
                    }
                    default -> throw new UnsupportedOperationException(method.getName());
                });
    }
}
