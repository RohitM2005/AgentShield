CREATE TABLE controlled_file_sandboxes (
    sandbox_instance_id UUID PRIMARY KEY,
    worker_instance_id UUID NOT NULL,
    status VARCHAR(16) NOT NULL,
    retired_reason VARCHAR(500),
    retired_by UUID REFERENCES users(id),
    retired_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_cf_sandboxes_status CHECK (status IN ('ACTIVE', 'RETIRED'))
);

CREATE TABLE controlled_file_fixtures (
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    fixture_id VARCHAR(16) NOT NULL,
    current_revision INTEGER NOT NULL DEFAULT 0,
    present BOOLEAN NOT NULL DEFAULT TRUE,
    reserved_execution_id UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (sandbox_instance_id, fixture_id),
    CONSTRAINT ck_cf_fixtures_id CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_fixtures_revision CHECK (current_revision >= 0)
);

CREATE TABLE controlled_file_requests (
    id UUID PRIMARY KEY,
    agent_id UUID NOT NULL REFERENCES agents(id),
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    action VARCHAR(16) NOT NULL,
    resource_id VARCHAR(64) NOT NULL,
    fixture_id VARCHAR(16) NOT NULL,
    expected_revision INTEGER NOT NULL,
    reason VARCHAR(300) NOT NULL,
    decision VARCHAR(32) NOT NULL DEFAULT 'HUMAN_APPROVAL',
    status VARCHAR(32) NOT NULL,
    canonical_hash VARCHAR(64) NOT NULL,
    approved_request_hash VARCHAR(64),
    reviewer_id UUID REFERENCES users(id),
    review_comment VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_cf_requests_action CHECK (action IN ('FILE_READ', 'FILE_UPDATE', 'FILE_DELETE')),
    CONSTRAINT ck_cf_requests_resource CHECK (resource_id IN ('synthetic-file:report', 'synthetic-file:archive')),
    CONSTRAINT ck_cf_requests_fixture CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_requests_expected_rev CHECK (expected_revision >= 0),
    CONSTRAINT ck_cf_requests_decision CHECK (decision = 'HUMAN_APPROVAL'),
    CONSTRAINT ck_cf_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED')),
    CONSTRAINT fk_cf_requests_fixture FOREIGN KEY (sandbox_instance_id, fixture_id) REFERENCES controlled_file_fixtures(sandbox_instance_id, fixture_id)
);

CREATE TABLE controlled_file_executions (
    execution_id UUID PRIMARY KEY,
    request_id UUID NOT NULL UNIQUE REFERENCES controlled_file_requests(id),
    agent_id UUID NOT NULL REFERENCES agents(id),
    sandbox_instance_id UUID NOT NULL REFERENCES controlled_file_sandboxes(sandbox_instance_id),
    operation VARCHAR(16) NOT NULL,
    fixture_id VARCHAR(16) NOT NULL,
    expected_revision INTEGER NOT NULL,
    approved_proposal_hash VARCHAR(64) NOT NULL,
    claim_expires_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(16) NOT NULL,
    receipt_outcome VARCHAR(16),
    before_revision INTEGER,
    after_revision INTEGER,
    reason_code VARCHAR(64),
    receipt_completed_at TIMESTAMPTZ,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reconciled_at TIMESTAMPTZ,
    CONSTRAINT ck_cf_exec_op CHECK (operation IN ('READ', 'UPDATE', 'DELETE')),
    CONSTRAINT ck_cf_exec_fixture CHECK (fixture_id IN ('report', 'archive')),
    CONSTRAINT ck_cf_exec_expected_rev CHECK (expected_revision >= 0),
    CONSTRAINT ck_cf_exec_status CHECK (status IN ('EXECUTING', 'EXECUTED', 'FAILED', 'UNCERTAIN')),
    CONSTRAINT ck_cf_exec_outcome CHECK (receipt_outcome IS NULL OR receipt_outcome IN ('APPLIED', 'NOT_APPLIED', 'UNCERTAIN')),
    CONSTRAINT fk_cf_exec_fixture FOREIGN KEY (sandbox_instance_id, fixture_id) REFERENCES controlled_file_fixtures(sandbox_instance_id, fixture_id)
);

CREATE INDEX idx_cf_requests_status_created ON controlled_file_requests (status, created_at DESC, id DESC);
CREATE INDEX idx_cf_requests_agent_created ON controlled_file_requests (agent_id, created_at DESC);
