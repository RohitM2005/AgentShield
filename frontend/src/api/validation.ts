import { ApiClientError } from './errors';
import {
  CANONICAL_ACTION_CATALOG, type Agent, type AgentStatus, type ApprovalAction, type AuditEvent,
  type ControlledFileExecutionRecord, type ControlledFileFixtureState, type ControlledFileRequestRecord,
  type ControlledFileSandboxState, type CreateAgentResponse, type DashboardStats, type LoginResponse,
  type Policy, type RequestRecord,
} from '../types/api';

type JsonObject = Record<string, unknown>;
type Guard<T> = (value: unknown) => value is T;
const object = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string';
const oneOf = (value: unknown, values: readonly string[]) => string(value) && values.includes(value);
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const shape = (value: unknown, required: string[], optional: string[] = []): value is JsonObject =>
  object(value) && required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(key => required.includes(key) || optional.includes(key));

export const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid = (value: unknown): value is string => string(value) && UUID_V4_PATTERN.test(value);
const utc = (value: unknown): value is string => {
  if (!string(value) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19);
};
const email = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
const agentKeys = ['id', 'agentCode', 'name', 'status'];
const agentFields = (v: JsonObject) =>
  uuid(v.id) && string(v.agentCode) && string(v.name) && oneOf(v.status, ['ACTIVE', 'DISABLED']);
const actions = CANONICAL_ACTION_CATALOG.map(item => item.action);
const resources = CANONICAL_ACTION_CATALOG.map(item => item.resource);
const statuses = ['BLOCKED', 'ALLOWED', 'PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED'];
const decisions = ['ALLOW', 'BLOCK', 'HUMAN_APPROVAL'];

export function loginResponse(value: unknown, now = Date.now()): LoginResponse {
  const valid = (v: unknown): v is LoginResponse =>
    shape(v, ['token', 'expiresAt', 'user']) && string(v.token) &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v.token) &&
    utc(v.expiresAt) && Date.parse(v.expiresAt) > now &&
    shape(v.user, ['id', 'email', 'role']) && uuid(v.user.id) &&
    string(v.user.email) && email.test(v.user.email) &&
    oneOf(v.user.role, ['ADMIN', 'APPROVER']);
  return verified(value, valid, 'The server returned an invalid or expired login response. Sign in again.');
}

export const isAgent: Guard<Agent> = (v): v is Agent => shape(v, agentKeys) && agentFields(v);
export const isRequest: Guard<RequestRecord> = (v): v is RequestRecord =>
  shape(v, ['id', 'agentId', 'action', 'resource', 'params', 'reason', 'decision', 'status',
    'riskScore', 'riskFactors', 'explanation', 'createdAt', 'expiresAt'], ['agentCode', 'agentName']) &&
  uuid(v.id) && uuid(v.agentId) && (!Object.hasOwn(v, 'agentCode') || string(v.agentCode)) &&
  (!Object.hasOwn(v, 'agentName') || string(v.agentName)) && oneOf(v.action, actions) &&
  oneOf(v.resource, resources) && object(v.params) && string(v.reason) && oneOf(v.decision, decisions) &&
  oneOf(v.status, statuses) && (v.riskScore === null || (count(v.riskScore) && v.riskScore <= 100)) &&
  Array.isArray(v.riskFactors) && v.riskFactors.every(string) && string(v.explanation) && utc(v.createdAt) &&
  (v.expiresAt === null || utc(v.expiresAt));
export const isPolicy: Guard<Policy> = (v): v is Policy =>
  shape(v, ['id', 'name', 'actionType', 'minSensitivity', 'effect', 'enabled']) &&
  uuid(v.id) && string(v.name) && oneOf(v.actionType, actions) &&
  oneOf(v.minSensitivity, ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']) &&
  oneOf(v.effect, ['BLOCK', 'REQUIRE_APPROVAL', 'ALLOW_WITH_LOG']) && typeof v.enabled === 'boolean';
export const isAuditEvent: Guard<AuditEvent> = (v): v is AuditEvent =>
  shape(v, ['id', 'requestId', 'eventType', 'actor', 'details', 'createdAt']) &&
  uuid(v.id) && (v.requestId === null || uuid(v.requestId)) && string(v.eventType) &&
  string(v.actor) && object(v.details) && utc(v.createdAt);
export const isDashboard: Guard<DashboardStats> = (v): v is DashboardStats =>
  shape(v, ['totalRequests', 'allowed', 'blocked', 'pending', 'executed', 'riskDistribution']) &&
  count(v.totalRequests) && count(v.allowed) && count(v.blocked) && count(v.pending) && count(v.executed) &&
  shape(v.riskDistribution, ['low', 'medium', 'high']) &&
  count(v.riskDistribution.low) && count(v.riskDistribution.medium) && count(v.riskDistribution.high);

export function listResponse<T>(value: unknown, item: Guard<T>): { items: T[]; total: number } {
  return verified(value, (v): v is { items: T[]; total: number } =>
    shape(v, ['items', 'total']) && Array.isArray(v.items) && v.items.every(item) && count(v.total));
}

export function registrationResponse(value: unknown, cacheControl: unknown): CreateAgentResponse {
  // The required directive is a complete token. A quoted occurrence inside an extension is insufficient.
  const directives = string(cacheControl) ? cacheControl.match(/(?:[^",]|"(?:[^"\\]|\\.)*")+/g) ?? [] : [];
  const noStore = directives.join(',') === cacheControl &&
    directives.some(directive => directive.trim().toLowerCase() === 'no-store');
  return verified(value, (v): v is CreateAgentResponse => noStore &&
    shape(v, [...agentKeys, 'apiKey']) && agentFields(v) && string(v.apiKey) && /^[!-~]+$/.test(v.apiKey),
    'Registration could not be verified. The server may have created the agent. Refresh Agent Management before taking further action.');
}

export function agentStatusResponse(value: unknown, id: string, status: AgentStatus): Agent {
  return verified(value, (v): v is Agent =>
    isAgent(v) && v.id.toLowerCase() === id.toLowerCase() && v.status === status,
    'The agent status change could not be verified. Refresh Agent Management before submitting another change.');
}

function sameJson(a: unknown, b: unknown): boolean {
  const stack: [unknown, unknown][] = [[a, b]];
  while (stack.length) {
    const [left, right] = stack.pop()!;
    if (Object.is(left, right)) continue;
    if (Array.isArray(left)) {
      if (!Array.isArray(right) || left.length !== right.length) return false;
      left.forEach((v, i) => stack.push([v, right[i]]));
    } else {
      if (!object(left) || !object(right)) return false;
      const keys = Object.keys(left);
      if (keys.length !== Object.keys(right).length) return false;
      for (const key of keys) {
        if (!Object.hasOwn(right, key)) return false;
        stack.push([left[key], right[key]]);
      }
    }
  }
  return true;
}

export function approvalResponse(value: unknown, original: RequestRecord, decision: ApprovalAction): RequestRecord {
  return verified(value, (v): v is RequestRecord =>
    isRequest(v) && v.status === (decision === 'APPROVE' ? 'APPROVED' : 'REJECTED') &&
    v.id.toLowerCase() === original.id.toLowerCase() && v.agentId.toLowerCase() === original.agentId.toLowerCase() &&
    v.decision === 'HUMAN_APPROVAL' && v.decision === original.decision &&
    v.action === original.action && v.resource === original.resource && v.reason === original.reason &&
    v.riskScore === original.riskScore && sameJson(v.riskFactors, original.riskFactors) &&
    sameInstant(v.createdAt, original.createdAt) && sameInstant(v.expiresAt, original.expiresAt) &&
    sameJson(v.params, original.params),
    'The approval response could not be verified. Refresh the Approval Center and reconcile the request before acting again.');
}

function sameInstant(a: string | null, b: string | null) {
  // Ignore padding zeros without losing fractional precision.
  const canonical = (value: string | null) => value?.replace(/(\.\d*?[1-9])0+Z$|\.0+Z$/, (_, fraction) => (fraction ?? '') + 'Z');
  return canonical(a) === canonical(b);
}

export function verified<T>(value: unknown, guard: Guard<T>,
  message = 'The server returned an unexpected response. Refresh to try again.'): T {
  if (guard(value)) return value;
  throw new ApiClientError({
    kind: 'server', status: null, code: 'RESPONSE_VERIFICATION_FAILED', message,
    requestId: null, isNetworkError: false, isAuthError: false, isForbiddenError: false,
  });
}

const cfActions = ['FILE_READ', 'FILE_UPDATE', 'FILE_DELETE'] as const;
const cfResources = ['synthetic-file:report', 'synthetic-file:archive'] as const;
const cfFixtures = ['report', 'archive'] as const;
const cfStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED'] as const;
const cfExecStatuses = ['EXECUTING', 'EXECUTED', 'FAILED', 'UNCERTAIN'] as const;
const cfOutcomes = ['APPLIED', 'NOT_APPLIED', 'UNCERTAIN'] as const;
const sha256Hex = (value: unknown): value is string => string(value) && /^[0-9a-f]{64}$/.test(value);

export const isControlledFileExecution: Guard<ControlledFileExecutionRecord> = (v): v is ControlledFileExecutionRecord =>
  shape(v, [
    'executionId', 'status', 'receiptOutcome', 'beforeRevision', 'afterRevision',
    'reasonCode', 'claimExpiresAt', 'claimedAt', 'receiptCompletedAt', 'reconciledAt',
  ]) &&
  uuid(v.executionId) &&
  oneOf(v.status, cfExecStatuses) &&
  (v.receiptOutcome === null || oneOf(v.receiptOutcome, cfOutcomes)) &&
  (v.beforeRevision === null || count(v.beforeRevision)) &&
  (v.afterRevision === null || count(v.afterRevision)) &&
  (v.reasonCode === null || string(v.reasonCode)) &&
  utc(v.claimExpiresAt) &&
  utc(v.claimedAt) &&
  (v.receiptCompletedAt === null || utc(v.receiptCompletedAt)) &&
  (v.reconciledAt === null || utc(v.reconciledAt));

export const isControlledFileRequest: Guard<ControlledFileRequestRecord> = (v): v is ControlledFileRequestRecord =>
  shape(v, [
    'id', 'agentId', 'sandboxInstanceId', 'action', 'resourceId', 'fixtureId', 'expectedRevision',
    'reason', 'decision', 'status', 'canonicalHash', 'approvedRequestHash', 'reviewComment',
    'createdAt', 'decidedAt', 'expiresAt', 'execution',
  ], ['agentCode', 'agentName']) &&
  uuid(v.id) &&
  uuid(v.agentId) &&
  uuid(v.sandboxInstanceId) &&
  (!Object.hasOwn(v, 'agentCode') || v.agentCode === null || string(v.agentCode)) &&
  (!Object.hasOwn(v, 'agentName') || v.agentName === null || string(v.agentName)) &&
  oneOf(v.action, cfActions) &&
  oneOf(v.resourceId, cfResources) &&
  oneOf(v.fixtureId, cfFixtures) &&
  count(v.expectedRevision) &&
  string(v.reason) &&
  v.decision === 'HUMAN_APPROVAL' &&
  oneOf(v.status, cfStatuses) &&
  sha256Hex(v.canonicalHash) &&
  (v.approvedRequestHash === null || sha256Hex(v.approvedRequestHash)) &&
  (v.reviewComment === null || string(v.reviewComment)) &&
  utc(v.createdAt) &&
  (v.decidedAt === null || utc(v.decidedAt)) &&
  utc(v.expiresAt) &&
  (v.execution === null || isControlledFileExecution(v.execution));

export const isControlledFileFixtureState: Guard<ControlledFileFixtureState> = (v): v is ControlledFileFixtureState =>
  shape(v, ['fixtureId', 'resourceId', 'present', 'currentRevision', 'reserved', 'reservedExecutionId']) &&
  oneOf(v.fixtureId, cfFixtures) &&
  oneOf(v.resourceId, cfResources) &&
  typeof v.present === 'boolean' &&
  count(v.currentRevision) &&
  typeof v.reserved === 'boolean' &&
  (v.reservedExecutionId === null || uuid(v.reservedExecutionId));

export const isControlledFileSandbox: Guard<ControlledFileSandboxState> = (v): v is ControlledFileSandboxState =>
  shape(v, ['sandboxInstanceId', 'status', 'workerConnected', 'fixtures']) &&
  uuid(v.sandboxInstanceId) &&
  oneOf(v.status, ['ACTIVE', 'RETIRED']) &&
  typeof v.workerConnected === 'boolean' &&
  Array.isArray(v.fixtures) &&
  v.fixtures.every(isControlledFileFixtureState);

export function controlledFileApprovalResponse(
  value: unknown,
  original: ControlledFileRequestRecord,
  decision: ApprovalAction,
): ControlledFileRequestRecord {
  const expectedStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  return verified(
    value,
    (v): v is ControlledFileRequestRecord =>
      isControlledFileRequest(v) &&
      v.status === expectedStatus &&
      v.id.toLowerCase() === original.id.toLowerCase() &&
      v.agentId.toLowerCase() === original.agentId.toLowerCase() &&
      v.sandboxInstanceId.toLowerCase() === original.sandboxInstanceId.toLowerCase() &&
      v.action === original.action &&
      v.resourceId === original.resourceId &&
      v.fixtureId === original.fixtureId &&
      v.expectedRevision === original.expectedRevision &&
      v.canonicalHash === original.canonicalHash &&
      v.approvedRequestHash === (decision === 'APPROVE' ? original.canonicalHash : null) &&
      sameInstant(v.createdAt, original.createdAt) &&
      sameInstant(v.expiresAt, original.expiresAt),
    'The controlled-file approval response could not be verified. Refresh and inspect before acting again.',
  );
}
