import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { createApiClient, ObsoleteRequest } from '../src/api/client';
import { resolveRuntimeConfig } from '../src/api/config';
import {
  agentStatusResponse, approvalResponse, controlledFileApprovalResponse, isAgent, isAuditEvent,
  isControlledFileRequest, isControlledFileSandbox, isDashboard, isPolicy,
  isRequest, listResponse, loginResponse, registrationResponse,
} from '../src/api/validation';
import { SessionBoundary, viewRequest } from '../src/auth/session';
import { inferredLifecycle } from '../src/components/ui/lifecycle';
import type { ControlledFileRequestRecord, Decision, RequestRecord, RequestStatus } from '../src/types/api';

const id = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const createdAt = '2026-12-10T12:00:00Z';
const expiresAt = '2026-12-10T12:15:00Z';
const issuedAt = Date.parse(createdAt);
const agent = { id, agentCode: 'TEST', name: 'Synthetic agent', status: 'ACTIVE' } as const;
const login = { token: 'test.header.signature', expiresAt, user: { id, email: 'test@example.test', role: 'ADMIN' } };
const request: RequestRecord = {
  id: other, agentId: id, action: 'SEND_BULK_EMAIL', resource: 'bulk-mailer',
  params: { audience: null, custom: { synthetic: ['entry'] } }, reason: 'Synthetic', decision: 'HUMAN_APPROVAL',
  status: 'PENDING', riskScore: null, riskFactors: [], explanation: 'Review required', createdAt, expiresAt,
};
const dashboard = { totalRequests: 1, allowed: 0, blocked: 0, pending: 1, executed: 0, riskDistribution: { low: 0, medium: 0, high: 0 } };

test('approved loopback modes and an exact explicitly approved HTTPS origin', () => {
  assert.equal(resolveRuntimeConfig({}).baseUrl, 'http://127.0.0.1:8081/api');
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    assert.equal(resolveRuntimeConfig({ VITE_API_MODE: 'live', VITE_API_BASE_URL: `http://${host}:8080/api/` }).configError, null);
  }
  const remote = { VITE_API_MODE: 'live', VITE_APPROVED_LIVE_API_ORIGIN: 'https://gateway.example.test:8443' };
  assert.equal(resolveRuntimeConfig({ ...remote, VITE_API_BASE_URL: 'https://gateway.example.test:8443/api' }).configError, null);
  assert.notEqual(resolveRuntimeConfig({ ...remote, VITE_API_BASE_URL: 'https://gateway.example.test/api' }).configError, null);
});

test('untrusted, ambiguous and mode-mismatched destinations expose only a fixed error', () => {
  for (const url of [
    '/api', '//127.0.0.1:8080/api', 'file:///api', 'http://user:fixture@localhost:8080/api',
    'http://localhost:8080/api?', 'http://localhost:8080/api#', 'http://localhost:8080/api?q=fixture',
    'http://remote.example.test:8080/api', 'https://unapproved.example.test/api',
    'http://localhost:8081/api', 'http://localhost:8080/api/extra', 'http://localhost:8080/other/../api',
    'http://127.1:8080/api', 'http://bad-host-:8080/api', 'http://localhost:99999/api',
  ]) {
    const result = resolveRuntimeConfig({ VITE_API_MODE: 'live', VITE_API_BASE_URL: url });
    assert.equal(result.mode, 'live');
    assert.equal(result.baseUrl, '');
    assert.ok(result.configError);
    assert.ok(!result.configError.includes('fixture'));
  }
  assert.ok(resolveRuntimeConfig({ VITE_API_MODE: 'live' }).configError);
  assert.ok(resolveRuntimeConfig({ VITE_API_BASE_URL: 'http://127.0.0.1:8080/api' }).configError);
});

test('approved isolated demo mock origins require explicit opt-in and never weaken live mode', () => {
  for (const port of ['8871', '8872']) {
    const ok = resolveRuntimeConfig({
      VITE_API_MODE: 'mock',
      VITE_API_BASE_URL: `http://127.0.0.1:${port}/api`,
      VITE_APPROVED_DEMO_MOCK_ORIGIN: `http://127.0.0.1:${port}`,
    });
    assert.equal(ok.mode, 'mock');
    assert.equal(ok.baseUrl, `http://127.0.0.1:${port}/api`);
    assert.equal(ok.configError, null);
  }

  for (const badEnv of [
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8872' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8873/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8873' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://localhost:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://localhost:8871' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:*' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://user:pass@127.0.0.1:8871' },
    { VITE_API_MODE: 'mock', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8871/api' },
    { VITE_API_MODE: 'mock', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8871' },
    { VITE_API_MODE: 'live', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8871' },
    { VITE_API_MODE: 'live', VITE_API_BASE_URL: 'http://127.0.0.1:8871/api', VITE_APPROVED_DEMO_MOCK_ORIGIN: 'http://127.0.0.1:8871', VITE_APPROVED_LIVE_API_ORIGIN: 'http://127.0.0.1:8871' },
  ]) {
    const bad = resolveRuntimeConfig(badEnv);
    assert.equal(bad.baseUrl, '');
    assert.ok(bad.configError);
  }
});

test('blocked destinations and endpoint overrides cause zero dispatches', async () => {
  const boundary = new SessionBoundary(() => issuedAt);
  boundary.activate(boundary.generation, login.token, expiresAt);
  let requests = 0;
  const adapter: AxiosAdapter = async config => {
    requests++;
    return reply(config, 200);
  };
  const invalid = createApiClient(resolveRuntimeConfig({ VITE_API_MODE: 'live', VITE_API_BASE_URL: '/api' }), boundary, () => {}, adapter);
  await assert.rejects(invalid.post('/auth/login', { password: 'fixture' }), /valid absolute/);
  await assert.rejects(invalid.get('/agents'), /valid absolute/);
  const valid = createApiClient(resolveRuntimeConfig({}), boundary, () => {}, adapter);
  for (const path of ['https://bad.example.test/agents', '//bad.example.test/agents', '/../agents', '/%2e%2e/agents', '/agents?url=test', '/agents\\other']) {
    await assert.rejects(valid.get(path), /endpoint path/);
  }
  assert.equal(requests, 0);
  await valid.get('/agents');
  assert.equal(requests, 1);
});

test('login requires complete identity, token and an unexpired valid UTC timestamp', () => {
  assert.equal(loginResponse(login, issuedAt).user.role, 'ADMIN');
  for (const bad of [
    { ...login, token: '' }, { ...login, token: undefined }, { ...login, user: { ...login.user, id: 'bad' } },
    { ...login, user: { ...login.user, role: 'OTHER' } }, { ...login, user: { ...login.user, email: 4 } },
    { ...login, user: { ...login.user, email: 'test@bad-host-.test' } },
    { ...login, expiresAt: '2026-02-30T12:00:00Z' }, { ...login, expiresAt: '2026-12-10T12:15:00+00:00' },
    { ...login, expiresAt: createdAt },
  ]) assert.throws(() => loginResponse(bad, issuedAt), /invalid or expired/);
});

test('list, request, audit, policy and dashboard schemas preserve legitimate nulls and open metadata', () => {
  assert.equal(listResponse({ items: [agent], total: 1 }, isAgent).total, 1);
  assert.throws(() => listResponse({ items: {}, total: 0 }, isAgent));
  assert.throws(() => listResponse({ items: [agent], total: -1 }, isAgent));
  assert.throws(() => listResponse({ items: [{ ...agent, id: 'bad' }], total: 1 }, isAgent));
  assert.equal(listResponse({ items: [request], total: 1 }, isRequest).items[0].riskScore, null);
  for (const change of [{ riskScore: 101 }, { params: null }, { riskScore: -1 }, { status: 'OTHER' }, { expiresAt: 123 }]) {
    assert.equal(isRequest({ ...request, ...change }), false);
  }
  assert.equal(isRequest({ ...request, expiresAt: null }), true);
  assert.equal(isAuditEvent({ id, requestId: null, eventType: 'FUTURE_EVENT', actor: 'system',
    details: { permitted: true, nested: { arbitrary: 4 } }, createdAt }), true);
  assert.equal(isAuditEvent({ id, requestId: 4, eventType: 'OTHER', actor: 'system', details: {}, createdAt }), false);
  assert.equal(isPolicy({ id, name: 'Policy', actionType: 'DRAFT_EMAIL', minSensitivity: 'INTERNAL',
    effect: 'ALLOW_WITH_LOG', enabled: true }), true);
  assert.equal(isPolicy({ id, name: 'Policy', actionType: 'DRAFT_EMAIL', minSensitivity: 'INTERNAL',
    effect: 'OTHER', enabled: 'true' }), false);
  assert.equal(isDashboard(dashboard), true);
  for (const change of [{ pending: -1 }, { allowed: 1.25 }, { riskDistribution: { low: 1, medium: null, high: 0 } }]) {
    assert.equal(isDashboard({ ...dashboard, ...change }), false);
  }
});

test('mutations require matching responses and a complete registration cache directive', () => {
  const credential = { ...agent, apiKey: 'synthetic-fixture' };
  assert.equal(registrationResponse(credential, 'private, No-Store').id, id);
  for (const header of [undefined, 'private', 'x-no-store', 'extension="foo,no-store,bar"', 'extension="foo,no-store']) {
    assert.throws(() => registrationResponse(credential, header),
      error => error instanceof Error && /may have created/.test(error.message) && !error.message.includes(credential.apiKey));
  }
  assert.throws(() => registrationResponse({ ...credential, apiKey: undefined }, 'no-store'));
  assert.throws(() => agentStatusResponse(agent, other, 'ACTIVE'));
  assert.throws(() => agentStatusResponse(agent, id, 'DISABLED'));
  assert.equal(agentStatusResponse({ ...agent, status: 'DISABLED' }, id, 'DISABLED').status, 'DISABLED');
  assert.equal(approvalResponse({ ...request, status: 'APPROVED' }, request, 'APPROVE').status, 'APPROVED');
  assert.equal(approvalResponse({ ...request, status: 'APPROVED', createdAt: '2026-12-10T12:00:00.000Z' },
    request, 'APPROVE').status, 'APPROVED');
  assert.equal(approvalResponse({ ...request, status: 'REJECTED' }, request, 'REJECT').status, 'REJECTED');
  for (const change of [{ id }, { status: 'EXECUTED' }, { status: 'REJECTED' }, { agentId: other },
    { params: { changed: true } }, { decision: 'ALLOW' }, { expiresAt: null }]) {
    assert.throws(() => approvalResponse({ ...request, status: 'APPROVED', ...change }, request, 'APPROVE'), /reconcile/);
  }
});

test('all lifecycle branches are inferred from decision and status without fabricated stages', () => {
  const cases: [Decision, RequestStatus, RequestStatus[]][] = [
    ['ALLOW', 'ALLOWED', ['ALLOWED']], ['ALLOW', 'EXECUTING', ['ALLOWED', 'EXECUTING']],
    ['ALLOW', 'EXECUTED', ['ALLOWED', 'EXECUTING', 'EXECUTED']], ['ALLOW', 'FAILED', ['ALLOWED', 'EXECUTING', 'FAILED']],
    ['HUMAN_APPROVAL', 'PENDING', ['PENDING']], ['HUMAN_APPROVAL', 'APPROVED', ['PENDING', 'APPROVED']],
    ['HUMAN_APPROVAL', 'EXECUTING', ['PENDING', 'APPROVED', 'EXECUTING']],
    ['HUMAN_APPROVAL', 'EXECUTED', ['PENDING', 'APPROVED', 'EXECUTING', 'EXECUTED']],
    ['HUMAN_APPROVAL', 'FAILED', ['PENDING', 'APPROVED', 'EXECUTING', 'FAILED']],
    ['HUMAN_APPROVAL', 'REJECTED', ['PENDING', 'REJECTED']], ['HUMAN_APPROVAL', 'EXPIRED', ['EXPIRED']],
    ['BLOCK', 'BLOCKED', ['BLOCKED']],
  ];
  for (const [decision, status, expected] of cases) assert.deepEqual(inferredLifecycle(decision, status), expected);
  assert.equal(inferredLifecycle('ALLOW', 'APPROVED'), null);
  assert.equal(inferredLifecycle('BLOCK', 'EXECUTED'), null);
  assert.equal(inferredLifecycle('HUMAN_APPROVAL', 'OTHER' as RequestStatus), null);
});

const reply = (config: InternalAxiosRequestConfig, status: number) =>
  ({ config, status, statusText: 'fixture', headers: {}, data: {} });

function delayedClient() {
  let now = issuedAt;
  const boundary = new SessionBoundary(() => now);
  const setSession = () => boundary.activate(boundary.rotate(), login.token, expiresAt);
  setSession();
  let denied = 0;
  const steps: ((status: number) => void)[] = [];
  const adapter: AxiosAdapter = config => new Promise((resolve, reject) => {
    steps.push(status => status < 400 ? resolve(reply(config, status))
      : reject(new AxiosError('fixture', undefined, config, undefined, reply(config, status))));
  });
  const api = createApiClient(resolveRuntimeConfig({}), boundary, () => { denied++; boundary.rotate(); }, adapter);
  return { api, boundary, setSession, denied: () => denied, release: (status: number) => steps.shift()!(status),
    expire: () => { now = Date.parse(expiresAt); } };
}

test('late 401 and success cannot affect a replacement session', async () => {
  for (const status of [401, 200]) {
    const fixture = delayedClient();
    const old = fixture.api.get('/agents');
    const rejected = assert.rejects(old, ObsoleteRequest);
    fixture.boundary.rotate();
    fixture.setSession();
    fixture.release(status);
    await rejected;
    assert.equal(fixture.denied(), 0);
    assert.ok(fixture.boundary.tokenFor(fixture.boundary.generation));
  }
});

test('current 401 clears authentication, while current 403 preserves it', async () => {
  for (const status of [401, 403]) {
    const f = delayedClient();
    const result = f.api.get('/agents');
    const rejected = assert.rejects(result);
    f.release(status);
    await rejected;
    assert.equal(f.denied(), status === 401 ? 1 : 0);
    assert.equal(Boolean(f.boundary.tokenFor(f.boundary.generation)), status === 403);
  }
});

test('view removal, logout and expiry invalidate delayed mutation callbacks without replay', async () => {
  for (const [path, reason] of [
    ['/agents', 'navigation'], ['/agents', 'logout'], [`/approvals/${other}/decision`, 'new-session'],
    [`/agents/${id}/status`, 'expiry'],
  ]) {
    const f = delayedClient();
    const view = new AbortController();
    const captured = viewRequest(f.boundary, view.signal);
    const promise = f.api.post(path, {}, { signal: captured.signal });
    const rejected = assert.rejects(promise, ObsoleteRequest);
    if (reason === 'navigation') view.abort();
    if (reason === 'logout') f.boundary.rotate();
    if (reason === 'new-session') f.setSession();
    if (reason === 'expiry') f.expire();
    f.release(200);
    await rejected;
    assert.equal(captured.isCurrent(), false);
  }
});

test('an obsolete login response cannot activate its old generation', async () => {
  const f = delayedClient();
  const old = f.boundary.rotate();
  const request = f.api.post('/auth/login', {});
  const rejected = assert.rejects(request, ObsoleteRequest);
  f.setSession();
  f.release(200);
  await rejected;
  assert.equal(f.boundary.activate(old, 'old', expiresAt), false);
  assert.equal(f.boundary.tokenFor(f.boundary.generation), login.token);
});

test('controlled-file request and sandbox validation stays separate and strict', () => {
  const cfHash = 'a'.repeat(64);
  const cfReq: ControlledFileRequestRecord = {
    id: other,
    agentId: id,
    agentCode: 'AGT-CF1',
    agentName: 'Controlled Agent',
    sandboxInstanceId: id,
    action: 'FILE_UPDATE',
    resourceId: 'synthetic-file:report',
    fixtureId: 'report',
    expectedRevision: 0,
    reason: 'Apply synthetic update',
    decision: 'HUMAN_APPROVAL',
    status: 'PENDING',
    canonicalHash: cfHash,
    approvedRequestHash: null,
    reviewComment: null,
    createdAt,
    decidedAt: null,
    expiresAt,
    execution: null,
  };

  assert.equal(isControlledFileRequest(cfReq), true);
  // Existing canonical validator rejects controlled-file records so existing queues stay isolated.
  assert.equal(isRequest(cfReq), false);

  const approved = controlledFileApprovalResponse(
    { ...cfReq, status: 'APPROVED', approvedRequestHash: cfHash, reviewComment: 'Approved update', decidedAt: createdAt },
    cfReq,
    'APPROVE',
  );
  assert.equal(approved.status, 'APPROVED');

  assert.throws(() =>
    controlledFileApprovalResponse(
      { ...cfReq, status: 'APPROVED', approvedRequestHash: 'b'.repeat(64) },
      cfReq,
      'APPROVE',
    ),
  );

  assert.equal(
    isControlledFileSandbox({
      sandboxInstanceId: id,
      status: 'ACTIVE',
      workerConnected: true,
      fixtures: [
        { fixtureId: 'archive', resourceId: 'synthetic-file:archive', present: true, currentRevision: 0, reserved: false, reservedExecutionId: null },
        { fixtureId: 'report', resourceId: 'synthetic-file:report', present: true, currentRevision: 1, reserved: true, reservedExecutionId: other },
      ],
    }),
    true,
  );
});
