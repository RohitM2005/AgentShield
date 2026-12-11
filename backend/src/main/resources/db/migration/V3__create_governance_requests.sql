CREATE TABLE policies (
    id UUID PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    action_type VARCHAR(64) NOT NULL,
    min_sensitivity VARCHAR(16) NOT NULL,
    effect VARCHAR(32) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_policies_sensitivity CHECK (min_sensitivity IN ('PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED')),
    CONSTRAINT ck_policies_effect CHECK (effect IN ('ALLOW_WITH_LOG', 'REQUIRE_APPROVAL', 'BLOCK'))
);

CREATE TABLE governance_requests (
    id UUID PRIMARY KEY,
    agent_id UUID NOT NULL REFERENCES agents(id),
    action VARCHAR(64) NOT NULL,
    resource VARCHAR(160) NOT NULL,
    params JSONB NOT NULL,
    reason VARCHAR(500) NOT NULL,
    decision VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL,
    risk_score INTEGER,
    risk_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
    explanation VARCHAR(500) NOT NULL,
    canonical_hash VARCHAR(64) NOT NULL,
    reviewer_id UUID REFERENCES users(id),
    review_comment VARCHAR(500),
    decided_at TIMESTAMPTZ,
    approved_request_hash VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ,
    CONSTRAINT ck_requests_decision CHECK (decision IN ('ALLOW', 'BLOCK', 'HUMAN_APPROVAL')),
    CONSTRAINT ck_requests_status CHECK (status IN ('ALLOWED', 'BLOCKED', 'PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED')),
    CONSTRAINT ck_requests_risk CHECK (risk_score IS NULL OR (risk_score BETWEEN 0 AND 100))
);

CREATE INDEX ix_requests_created_at ON governance_requests (created_at DESC);
CREATE INDEX ix_requests_agent_created ON governance_requests (agent_id, created_at DESC);
CREATE INDEX ix_requests_status_created ON governance_requests (status, created_at DESC);

INSERT INTO policies (id, name, action_type, min_sensitivity, effect) VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Allow permitted customer reads', 'READ_CUSTOMERS', 'CONFIDENTIAL', 'ALLOW_WITH_LOG'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'Require approval for bulk email', 'SEND_BULK_EMAIL', 'CONFIDENTIAL', 'REQUIRE_APPROVAL'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Block security setting changes', 'CHANGE_SECURITY_SETTING', 'RESTRICTED', 'BLOCK'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'Require approval for archive deletion', 'DELETE_FILE', 'RESTRICTED', 'REQUIRE_APPROVAL'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', 'Allow permitted report updates', 'UPDATE_REPORT', 'INTERNAL', 'ALLOW_WITH_LOG');
