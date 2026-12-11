CREATE TABLE users (
    id UUID PRIMARY KEY,
    email VARCHAR(120) NOT NULL,
    role VARCHAR(16) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_users_role CHECK (role IN ('ADMIN', 'APPROVER'))
);

CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email));
