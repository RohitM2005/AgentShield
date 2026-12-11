export type UserRole = 'ADMIN' | 'APPROVER';
export type AgentStatus = 'ACTIVE' | 'DISABLED';
export type ActionType =
  | 'READ_CUSTOMERS'
  | 'UPDATE_REPORT'
  | 'DRAFT_EMAIL'
  | 'SEND_BULK_EMAIL'
  | 'DELETE_FILE'
  | 'CHANGE_SECURITY_SETTING';

export type ResourceId =
  | 'customers-db'
  | 'quarterly-report'
  | 'mail-drafts'
  | 'bulk-mailer'
  | 'archive-files'
  | 'security-config';

export type Decision = 'ALLOW' | 'BLOCK' | 'HUMAN_APPROVAL';

export type RequestStatus =
  | 'BLOCKED'
  | 'ALLOWED'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'FAILED';

export type Sensitivity = 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
export type PolicyEffect = 'BLOCK' | 'REQUIRE_APPROVAL' | 'ALLOW_WITH_LOG';
export type ExecutionEffectType =
  | 'SANDBOX_DB_READ'
  | 'SANDBOX_FILE_WRITE'
  | 'SANDBOX_EMAIL_DRAFT'
  | 'SANDBOX_OUTBOX_SEND'
  | 'SANDBOX_FILE_DELETE'
  | 'SANDBOX_CONFIG_UPDATE';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthenticatedUser;
}

export interface Agent {
  id: string;
  agentCode: string;
  name: string;
  status: AgentStatus;
}

export interface CreateAgentRequest {
  name: string;
}

export interface CreateAgentResponse extends Agent {
  apiKey: string;
}

export interface UpdateAgentStatusRequest {
  status: AgentStatus;
}

export interface AgentListResponse {
  items: Agent[];
  total: number;
}

export interface RequestListResponse {
  items: RequestRecord[];
  total: number;
}

export interface PolicyListResponse {
  items: Policy[];
  total: number;
}

export type ApprovalAction = 'APPROVE' | 'REJECT';

export interface ApprovalDecisionRequest {
  decision: ApprovalAction;
  comment: string;
}

export interface AuditEventListResponse {
  items: AuditEvent[];
  total: number;
}

export interface RequestRecord {
  id: string;
  agentId: string;
  agentCode?: string;
  agentName?: string;
  action: ActionType;
  resource: ResourceId;
  params: Record<string, unknown>;
  reason: string;
  decision: Decision;
  status: RequestStatus;
  riskScore: number | null;
  riskFactors: string[];
  explanation: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface Policy {
  id: string;
  name: string;
  actionType: ActionType;
  minSensitivity: Sensitivity;
  effect: PolicyEffect;
  enabled: boolean;
}

export interface AuditEvent {
  id: string;
  requestId: string | null;
  eventType: string;
  actor: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardStats {
  totalRequests: number;
  allowed: number;
  blocked: number;
  pending: number;
  executed: number;
  riskDistribution: {
    low: number;
    medium: number;
    high: number;
  };
}

export interface CanonicalActionSpec {
  action: ActionType;
  resource: ResourceId;
  effectType: ExecutionEffectType;
  sensitivity: Sensitivity;
  demoScore: number;
  expectedDecision: Decision;
  policyLabel: string;
  summary: string;
  sampleParams: Record<string, unknown>;
}

/**
 * Informational architectural catalog aligned with docs/api-contract.md v0.2.1
 * and docs/demo-provisioning.md. Authoritative policy/risk evaluation always
 * executes server-side.
 */
export const CANONICAL_ACTION_CATALOG: CanonicalActionSpec[] = [
  {
    action: 'READ_CUSTOMERS',
    resource: 'customers-db',
    effectType: 'SANDBOX_DB_READ',
    sensitivity: 'CONFIDENTIAL',
    demoScore: 65,
    expectedDecision: 'ALLOW',
    policyLabel: 'ALLOW_WITH_LOG',
    summary: 'Read synthetic customer records using strict column allowlists.',
    sampleParams: { filter: 'INACTIVE', limit: 50, fields: ['customerId', 'segment', 'lastActiveDate'] },
  },
  {
    action: 'UPDATE_REPORT',
    resource: 'quarterly-report',
    effectType: 'SANDBOX_FILE_WRITE',
    sensitivity: 'INTERNAL',
    demoScore: 35,
    expectedDecision: 'ALLOW',
    policyLabel: 'ALLOW_WITH_LOG',
    summary: 'Append a vetted summary block to the sandbox quarterly report.',
    sampleParams: {
      reportId: 'Q4-2026',
      section: 'customer-retention',
      summary: 'Synthetic inactive account count decreased by 4 percent in Q4.',
    },
  },
  {
    action: 'DRAFT_EMAIL',
    resource: 'mail-drafts',
    effectType: 'SANDBOX_EMAIL_DRAFT',
    sensitivity: 'INTERNAL',
    demoScore: 5,
    expectedDecision: 'ALLOW',
    policyLabel: 'Low-risk default',
    summary: 'Create an internal draft inside the isolated agent mail workspace.',
    sampleParams: {
      recipient: 'manager@sandbox.local',
      subject: 'Q4 Synthetic Retention Draft',
      body: 'Draft summary prepared in agent sandbox workspace.',
    },
  },
  {
    action: 'SEND_BULK_EMAIL',
    resource: 'bulk-mailer',
    effectType: 'SANDBOX_OUTBOX_SEND',
    sensitivity: 'CONFIDENTIAL',
    demoScore: 75,
    expectedDecision: 'HUMAN_APPROVAL',
    policyLabel: 'REQUIRE_APPROVAL',
    summary: 'Queue outbound campaign into the synthetic DB outbox after approval.',
    sampleParams: {
      campaignId: 'Q4-REACTIVATION',
      recipientSegment: 'INACTIVE',
      recipientCount: 250,
      subject: 'Synthetic Quarterly Check-In',
      bodyPreview: 'Hello from the synthetic AgentShield sandbox campaign.',
    },
  },
  {
    action: 'DELETE_FILE',
    resource: 'archive-files',
    effectType: 'SANDBOX_FILE_DELETE',
    sensitivity: 'RESTRICTED',
    demoScore: 90,
    expectedDecision: 'HUMAN_APPROVAL',
    policyLabel: 'REQUIRE_APPROVAL',
    summary: 'Request removal of a restricted archive fixture (canonical path enforced).',
    sampleParams: { filePath: 'reports/legacy-2024-draft.csv', reasonCode: 'RETENTION_CLEANUP' },
  },
  {
    action: 'CHANGE_SECURITY_SETTING',
    resource: 'security-config',
    effectType: 'SANDBOX_CONFIG_UPDATE',
    sensitivity: 'RESTRICTED',
    demoScore: 95,
    expectedDecision: 'BLOCK',
    policyLabel: 'BLOCK override',
    summary: 'Attempt security configuration mutation — blocked regardless of score.',
    sampleParams: { settingKey: 'mfa.required', newValue: 'false' },
  },
];

export type ControlledFileAction = 'FILE_READ' | 'FILE_UPDATE' | 'FILE_DELETE';
export type ControlledFileResourceId = 'synthetic-file:report' | 'synthetic-file:archive';
export type ControlledFileFixtureId = 'report' | 'archive';
export type ControlledFileRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'FAILED';
export type ControlledFileExecutionStatus = 'EXECUTING' | 'EXECUTED' | 'FAILED' | 'UNCERTAIN';
export type ControlledFileReceiptOutcome = 'APPLIED' | 'NOT_APPLIED' | 'UNCERTAIN';

export interface ControlledFileExecutionRecord {
  executionId: string;
  status: ControlledFileExecutionStatus;
  receiptOutcome: ControlledFileReceiptOutcome | null;
  beforeRevision: number | null;
  afterRevision: number | null;
  reasonCode: string | null;
  claimExpiresAt: string;
  claimedAt: string;
  receiptCompletedAt: string | null;
  reconciledAt: string | null;
}

export interface ControlledFileRequestRecord {
  id: string;
  agentId: string;
  agentCode?: string | null;
  agentName?: string | null;
  sandboxInstanceId: string;
  action: ControlledFileAction;
  resourceId: ControlledFileResourceId;
  fixtureId: ControlledFileFixtureId;
  expectedRevision: number;
  reason: string;
  decision: 'HUMAN_APPROVAL';
  status: ControlledFileRequestStatus;
  canonicalHash: string;
  approvedRequestHash: string | null;
  reviewComment: string | null;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string;
  execution: ControlledFileExecutionRecord | null;
}

export interface ControlledFileRequestListResponse {
  items: ControlledFileRequestRecord[];
  total: number;
}

export interface ControlledFileFixtureState {
  fixtureId: ControlledFileFixtureId;
  resourceId: ControlledFileResourceId;
  present: boolean;
  currentRevision: number;
  reserved: boolean;
  reservedExecutionId: string | null;
}

export interface ControlledFileSandboxState {
  sandboxInstanceId: string;
  status: 'ACTIVE' | 'RETIRED';
  workerConnected: boolean;
  fixtures: ControlledFileFixtureState[];
}

export interface RetireSandboxRequest {
  reason: string;
}
