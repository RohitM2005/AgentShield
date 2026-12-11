CREATE TABLE execution_records (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES governance_requests(id),
    agent_id UUID NOT NULL REFERENCES agents(id),
    status VARCHAR(16) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    result JSONB,
    failure JSONB,
    CONSTRAINT ck_execution_record_status CHECK (status IN ('EXECUTING', 'EXECUTED', 'FAILED'))
);

CREATE TABLE synthetic_effects (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES governance_requests(id),
    effect_type VARCHAR(32) NOT NULL,
    summary VARCHAR(500) NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE synthetic_customers (
    customer_id VARCHAR(40) PRIMARY KEY,
    segment VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL,
    last_active_date DATE NOT NULL
);

INSERT INTO synthetic_customers (customer_id, segment, status, last_active_date) VALUES
('SYN-CUST-001', 'INACTIVE', 'INACTIVE', '2026-08-01'),
('SYN-CUST-002', 'ACTIVE', 'ACTIVE', '2026-12-01'),
('SYN-CUST-003', 'INACTIVE', 'INACTIVE', '2026-07-15');

CREATE TABLE synthetic_reports (
    report_id VARCHAR(40) NOT NULL,
    section VARCHAR(60) NOT NULL,
    summary VARCHAR(1000) NOT NULL,
    updated_by_request UUID NOT NULL UNIQUE REFERENCES governance_requests(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (report_id, section)
);

CREATE TABLE synthetic_email_drafts (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES governance_requests(id),
    recipient VARCHAR(120) NOT NULL,
    subject VARCHAR(160) NOT NULL,
    body VARCHAR(2000) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE synthetic_outbox (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES governance_requests(id),
    campaign_id VARCHAR(40) NOT NULL,
    recipient_segment VARCHAR(24) NOT NULL,
    recipient_count INTEGER NOT NULL,
    subject VARCHAR(160) NOT NULL,
    body_preview VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE synthetic_archive_files (
    path VARCHAR(120) PRIMARY KEY,
    content_summary VARCHAR(250) NOT NULL
);

INSERT INTO synthetic_archive_files (path, content_summary)
VALUES ('reports/legacy-2024-draft.csv', 'Synthetic archived quarterly report fixture');

CREATE TABLE synthetic_settings (
    setting_key VARCHAR(64) PRIMARY KEY,
    setting_value VARCHAR(64) NOT NULL,
    updated_by_request UUID UNIQUE REFERENCES governance_requests(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO synthetic_settings (setting_key, setting_value) VALUES
('mfa.required', 'true'), ('approval.expiryMinutes', '15'), ('audit.retentionDays', '365');
