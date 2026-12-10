import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config.js'
import { requestHash } from '../src/request-hash.js'
import { openStore } from '../src/store.js'

const cases = [
  ['READ_CUSTOMERS', 'customers-db', { filter: 'ACTIVE', limit: 2 }, 'ALLOW', 'ALLOWED', 65],
  ['UPDATE_REPORT', 'quarterly-report', { reportId: 'demo-report', section: 'Totals', summary: 'Synthetic report' }, 'ALLOW', 'ALLOWED', 35],
  ['DRAFT_EMAIL', 'mail-drafts', { recipient: 'reader@sandbox.local', subject: 'Synthetic note', body: 'Synthetic content' }, 'ALLOW', 'ALLOWED', 5],
  ['SEND_BULK_EMAIL', 'bulk-mailer', { campaignId: 'demo', recipientSegment: 'INACTIVE', recipientCount: 2, subject: 'Synthetic note', bodyPreview: 'Synthetic content' }, 'HUMAN_APPROVAL', 'PENDING', 75],
  ['DELETE_FILE', 'archive-files', { filePath: 'reports/demo.csv' }, 'HUMAN_APPROVAL', 'PENDING', 90],
  ['CHANGE_SECURITY_SETTING', 'security-config', { settingKey: 'mfa.required', newValue: 'false' }, 'BLOCK', 'BLOCKED', null],
]
function proposal(index) {
  const [action, resource, params] = cases[index]
  return { action, resource, params, reason: 'Synthetic governance test' }
}
const clock = Date.parse('2026-12-10T12:00:00Z')
const deadline = 15 * 60 * 1000

async function fixture(t) {
  const config = readConfig({
    MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
    MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
    MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
  })
  const directory = mkdtempSync(join(tmpdir(), 'agentshield-m22-'))
  const filename = join(directory, 'test.sqlite')
  const store = openStore(filename, config)
  const database = new DatabaseSync(filename)
  let now = clock
  const app = await createApp(config, store, () => now)
  t.after(async () => {
    await app.close()
    database.close()
    store.close()
    rmSync(directory, { recursive: true, force: true })
  })
  async function login(role, password) {
    const result = await app.inject({
      method: 'POST', url: '/api/auth/login', payload: { email: role + '@agentshield.local', password },
    })
    assert.equal(result.statusCode, 200)
    return { authorization: 'Bearer ' + result.json().token }
  }
  const admin = await login('admin', config.adminPassword)
  const approver = await login('approver', config.approverPassword)
  async function register(name) {
    const result = await app.inject({ method: 'POST', url: '/api/agents', headers: admin, payload: { name } })
    assert.equal(result.statusCode, 201)
    return result.json()
  }
  const agent = await register('Synthetic Operations Assistant')
  const observer = await register('Synthetic Observer')
  store.provisionDemo(agent.id, new Date(now).toISOString())
  const submit = (payload, key = agent.apiKey) => app.inject({
    method: 'POST', url: '/api/requests', headers: { 'x-api-key': key }, payload,
  })
  const status = (id, key = agent.apiKey) => app.inject({
    url: '/api/requests/' + id + '/status', headers: { 'x-api-key': key },
  })
  const pending = (headers = approver, query = '') => app.inject({ url: '/api/requests/pending' + query, headers })
  const decide = (id, payload, headers = approver) => app.inject({
    method: 'POST', url: '/api/approvals/' + id + '/decision', headers, payload,
  })
  return { app, config, filename, database, admin, approver, agent, observer, submit, status, pending, decide,
    setTime(value) { now = value } }
}

test('six canonical HTTP proposals yield the documented decisions and approval deadline', async t => {
  const { app, agent } = await fixture(t)
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const headers = { 'x-api-key': agent.apiKey, 'content-type': 'application/json' }
  for (const [index, [action, resource, , decision, state, score]] of cases.entries()) {
    const result = await fetch(url + '/api/requests', { method: 'POST', headers, body: JSON.stringify(proposal(index)) })
    assert.equal(result.status, 201, action)
    const body = await result.json()
    assert.deepEqual([body.action, body.resource, body.agentId, body.decision, body.status, body.riskScore],
      [action, resource, agent.id, decision, state, score])
    assert.equal(body.expiresAt, state === 'PENDING' ? new Date(clock + deadline).toISOString() : null)
    const polled = await fetch(url + '/api/requests/' + body.id + '/status', { headers })
    assert.equal(polled.status, 200)
    assert.deepEqual(await polled.json(), body)
  }
})

test('governance denies invalid requests, missing grants, disabled agents and foreign access', async t => {
  const { app, admin, submit, status, agent, observer } = await fixture(t)
  assert.equal((await submit(proposal(0), randomBytes(32).toString('base64url'))).statusCode, 401)
  for (const body of [
    { ...proposal(0), resource: 'archive-files' },
    { ...proposal(0), params: { filter: 'ACTIVE', limit: '2' } },
    { ...proposal(4), params: { filePath: '../archive.csv' } },
    ...Object.entries({ agentId: observer.id, agentCode: observer.agentCode, riskScore: 1, decision: 'ALLOW',
      status: 'ALLOWED', resourceSensitivity: 'PUBLIC' }).map(([key, value]) => ({ ...proposal(0), [key]: value })),
  ]) assert.equal((await submit(body)).statusCode, 400)

  const valid = (await submit(proposal(0))).json()
  assert.equal((await status(valid.id, observer.apiKey)).statusCode, 403)
  assert.equal((await status(randomUUID())).statusCode, 404)
  assert.equal((await status('not-a-uuid')).statusCode, 400)
  assert.equal((await status(valid.id, '')).statusCode, 401)

  const unpermitted = await submit(proposal(2), observer.apiKey)
  assert.equal(unpermitted.statusCode, 201)
  assert.equal(unpermitted.json().status, 'BLOCKED')
  assert.equal(unpermitted.json().riskScore, null)
  assert.match(unpermitted.json().explanation, /permission/)
  assert.equal((await app.inject({
    method: 'PATCH', url: '/api/agents/' + agent.id + '/status', headers: admin, payload: { status: 'DISABLED' },
  })).statusCode, 200)
  const disabled = await submit(proposal(2))
  assert.equal(disabled.statusCode, 201)
  assert.equal(disabled.json().status, 'BLOCKED')
  assert.match(disabled.json().explanation, /disabled/)
})

test('policy tiers and precedence are applied before fixture score-based allowance', async t => {
  const { database, submit } = await fixture(t)
  const addPolicy = database.prepare('INSERT INTO policies VALUES (?, ?, ?, ?, ?, ?)')
  addPolicy.run(randomUUID(), 'High-only block', 'DRAFT_EMAIL', 'RESTRICTED', 'BLOCK', 1)
  addPolicy.run(randomUUID(), 'Disabled block', 'DRAFT_EMAIL', 'PUBLIC', 'BLOCK', 0)
  assert.equal((await submit(proposal(2))).json().decision, 'ALLOW')
  addPolicy.run(randomUUID(), 'Mandatory approval', 'DRAFT_EMAIL', 'PUBLIC', 'REQUIRE_APPROVAL', 1)
  assert.equal((await submit(proposal(2))).json().decision, 'HUMAN_APPROVAL')
  addPolicy.run(randomUUID(), 'Mandatory block', 'DRAFT_EMAIL', 'PUBLIC', 'BLOCK', 1)
  const denied = await submit(proposal(2))
  assert.equal(denied.statusCode, 201)
  assert.deepEqual([denied.json().decision, denied.json().riskScore], ['BLOCK', null])
})

test('request and policy listings enforce roles, filters and exclusive deadline with one expiry audit', async t => {
  const { app, admin, approver, observer, submit, status, setTime, database, config } = await fixture(t)
  for (const url of ['/api/requests', '/api/policies']) {
    assert.equal((await app.inject({ url })).statusCode, 401)
    assert.equal((await app.inject({ url, headers: approver })).statusCode, 403)
    assert.equal((await app.inject({ url, headers: { 'x-api-key': observer.apiKey } })).statusCode, 401)
  }
  const policies = await app.inject({ url: '/api/policies', headers: admin })
  assert.equal(policies.statusCode, 200)
  assert.equal(policies.json().total, 5)

  const bulk = (await submit(proposal(3))).json()
  const deletion = (await submit(proposal(4))).json()
  await submit(proposal(0))
  const list = url => app.inject({ url: '/api/requests' + url, headers: admin })
  const first = await list('?status=PENDING&decision=HUMAN_APPROVAL&size=1&page=0')
  const second = await list('?status=PENDING&decision=HUMAN_APPROVAL&size=1&page=1')
  assert.equal(first.json().total, 2)
  assert.equal(second.json().items.length, 1)
  assert.notEqual(first.json().items[0].id, second.json().items[0].id)
  assert.equal((await list('?search=BULK-MAILER')).json().items[0].id, bulk.id)
  assert.equal((await list('?status=UNKNOWN')).statusCode, 400)
  setTime(clock + deadline - 1)
  assert.equal((await status(bulk.id)).json().status, 'PENDING')
  setTime(clock + deadline)
  assert.equal((await status(bulk.id)).json().status, 'EXPIRED')
  assert.equal((await status(bulk.id)).statusCode, 200)
  assert.equal((await list('?status=EXPIRED')).statusCode, 401)
  const login = await app.inject({ method: 'POST', url: '/api/auth/login',
    payload: { email: 'admin@agentshield.local', password: config.adminPassword } })
  assert.equal(login.statusCode, 200)
  const expired = await app.inject({ url: '/api/requests?status=EXPIRED',
    headers: { authorization: 'Bearer ' + login.json().token } })
  assert.equal(expired.statusCode, 200)
  assert.equal(expired.json().total, 2)
  assert.equal((await status(deletion.id)).json().status, 'EXPIRED')
  assert.equal(database.prepare("SELECT count(*) AS total FROM audit_events WHERE event_type = 'REQUEST_EXPIRED'").get().total, 2)
})

test('original request hash and synthetic text persist outside redacted API and audit views', async t => {
  const { app, admin, config, filename, database, agent, submit, status } = await fixture(t)
  const marker = randomBytes(24).toString('hex')
  const original = { ...proposal(2), reason: marker, params: { ...proposal(2).params, body: agent.apiKey } }
  const response = await submit(original)
  assert.equal(response.statusCode, 201)
  const { id } = response.json()
  const row = database.prepare('SELECT * FROM requests WHERE id = ?').get(id)
  const hashInput = { requestId: id, agentId: agent.id, action: original.action, resource: original.resource, params: original.params }
  assert.equal(row.request_hash, requestHash(hashInput))
  assert.notEqual(row.request_hash, requestHash({ ...hashInput, requestId: randomUUID() }))
  assert.deepEqual(JSON.parse(row.params), original.params)
  assert.equal(row.reason === marker, true)
  assert.throws(() => database.prepare('UPDATE requests SET params = ? WHERE id = ?').run('{}', id), /immutable/)
  assert.throws(() => database.prepare('DELETE FROM requests WHERE id = ?').run(id), /immutable/)
  const restarted = openStore(filename, config)
  try {
    assert.equal(restarted.getOwnedRequest(id, agent.id, clock).id, id)
    assert.equal(restarted.listRequests({ page: 0, size: 20 }, clock).total, 1)
  } finally {
    restarted.close()
  }
  const listed = await app.inject({ url: '/api/requests', headers: admin })
  const audit = database.prepare('SELECT details FROM audit_events WHERE request_id = ?').all(id)
  assert.equal(audit.length, 1)
  for (const content of [response.body, (await status(id)).body, listed.body, JSON.stringify(audit)]) {
    assert.equal(content.includes(marker), false)
    assert.equal(content.includes(agent.apiKey), false)
    assert.equal(content.includes(row.request_hash), false)
  }
})

const approval = { decision: 'APPROVE', comment: 'Reviewed synthetic request' }
const rejection = { decision: 'REJECT', comment: 'Rejected synthetic request' }

test('both human roles can view the pending queue with deterministic filtered pagination', async t => {
  const { admin, approver, agent, pending, submit } = await fixture(t)
  const bulk = (await submit(proposal(3))).json()
  const archive = (await submit(proposal(4))).json()
  await submit(proposal(0))
  await submit(proposal(5))
  for (const headers of [admin, approver]) {
    const result = await pending(headers)
    assert.equal(result.statusCode, 200)
    assert.deepEqual(result.json(), { items: [bulk, archive].sort((a, b) => a.id.localeCompare(b.id)), total: 2 })
  }
  const filtered = await pending(approver, '?search=BULK-MAILER&size=1&page=0')
  assert.deepEqual(filtered.json(), { items: [bulk], total: 1 })
  assert.deepEqual((await pending(approver, '?search=BULK-MAILER&size=1&page=1')).json(), { items: [], total: 1 })
  assert.equal((await pending(approver, '?status=PENDING')).statusCode, 400)
  assert.equal((await pending(approver, '?sort=createdAt')).statusCode, 400)
  for (const headers of [{}, { authorization: 'Bearer invalid' }, { 'x-api-key': agent.apiKey }]) {
    assert.equal((await pending(headers)).statusCode, 401)
  }
})

test('approve and reject persist authenticated reviewer, original hash, deadline and redacted audit', async t => {
  const { admin, approver, agent, database, pending, decide, status, submit, setTime } = await fixture(t)
  const sensitive = randomBytes(24).toString('hex')
  const payload = { ...proposal(3), reason: sensitive, params: { ...proposal(3).params, bodyPreview: sensitive } }
  const bulk = (await submit(payload)).json()
  const archive = (await submit(proposal(4))).json()
  assert.equal((await pending()).body.includes(sensitive), false)
  const original = database.prepare('SELECT * FROM requests WHERE id = ?').get(bulk.id)
  setTime(clock + 1000)
  for (const [request, sent, headers, state, role] of [
    [bulk, { ...approval, comment: sensitive }, approver, 'APPROVED', 'APPROVER'],
    [archive, rejection, admin, 'REJECTED', 'ADMIN'],
  ]) {
    const result = await decide(request.id, sent, headers)
    assert.equal(result.statusCode, 200)
    assert.deepEqual(result.json(), { ...request, status: state })
    assert.equal(result.body.includes(sensitive), false)
    const saved = database.prepare('SELECT a.*, u.role FROM approvals a JOIN users u ON u.id = a.reviewer_id WHERE a.request_id = ?').get(request.id)
    assert.equal(saved.role, role)
    assert.equal(saved.decision, sent.decision)
    assert.equal(saved.comment === sent.comment, true)
    assert.equal(saved.decided_at, new Date(clock + 1000).toISOString())
    assert.equal(saved.expires_at, request.expiresAt)
    assert.equal((await status(request.id, agent.apiKey)).json().status, state)
    assert.equal((await decide(request.id, approval)).statusCode, 409)
    assert.equal((await decide(request.id, rejection)).statusCode, 409)
  }
  const savedHash = database.prepare('SELECT request_hash FROM approvals WHERE request_id = ?').get(bulk.id).request_hash
  assert.equal(savedHash, original.request_hash)
  assert.deepEqual({ ...database.prepare('SELECT * FROM requests WHERE id = ?').get(bulk.id) }, { ...original, status: 'APPROVED' })
  const audit = database.prepare("SELECT * FROM audit_events WHERE event_type IN ('APPROVAL_GRANTED','APPROVAL_REJECTED') ORDER BY rowid").all()
  assert.deepEqual(audit.map(row => row.event_type), ['APPROVAL_GRANTED', 'APPROVAL_REJECTED'])
  assert.equal(JSON.stringify(audit).includes(sensitive), false)
  assert.equal(JSON.stringify(audit).includes(savedHash), false)
  assert.equal(audit[0].actor, database.prepare('SELECT reviewer_id FROM approvals WHERE request_id = ?').get(bulk.id).reviewer_id)
  assert.throws(() => database.exec('UPDATE approvals SET decision = decision'), /immutable/)
  assert.deepEqual((await pending()).json(), { items: [], total: 0 })
})

test('decision route rejects malformed, spoofed, missing and non-pending requests', async t => {
  const { agent, database, submit, decide } = await fixture(t)
  const bulk = (await submit(proposal(3))).json()
  for (const headers of [{}, { authorization: 'Bearer invalid' }, { 'x-api-key': agent.apiKey }]) {
    assert.equal((await decide(bulk.id, approval, headers)).statusCode, 401)
  }
  for (const body of [
    { decision: 'APPROVE' }, { ...approval, comment: 'x' }, { ...approval, comment: 'x'.repeat(501) },
    { ...approval, decision: 'ACCEPT' }, { ...approval, reviewerId: randomUUID() },
    { ...approval, params: {} }, { ...approval, actor: 'someone else' },
  ]) assert.equal((await decide(bulk.id, body)).statusCode, 400)
  assert.equal((await decide('malformed', approval)).statusCode, 400)
  assert.equal((await decide(randomUUID(), approval)).statusCode, 404)
  const allowed = (await submit(proposal(0))).json()
  const blocked = (await submit(proposal(5))).json()
  for (const request of [allowed, blocked]) assert.equal((await decide(request.id, approval)).statusCode, 409)
  for (const transition of ['EXECUTING', 'EXECUTED', 'FAILED']) {
    database.prepare('UPDATE requests SET status = ? WHERE id = ?').run(transition, bulk.id)
    assert.equal((await decide(bulk.id, approval)).statusCode, 409)
  }
  assert.equal(database.prepare('SELECT count(*) AS total FROM approvals').get().total, 0)
})

test('deadline equality expires pending and unexecuted approvals without extending their deadline', async t => {
  const { app, config, pending, submit, decide, status, database, setTime } = await fixture(t)
  const expiredOnDecision = (await submit(proposal(3))).json()
  const expiredOnQueue = (await submit(proposal(4))).json()
  const approved = (await submit(proposal(3))).json()
  setTime(clock + deadline - 1)
  assert.equal((await decide(approved.id, approval)).statusCode, 200)
  assert.equal((await pending()).json().total, 2)
  setTime(clock + deadline)
  const login = await app.inject({ method: 'POST', url: '/api/auth/login',
    payload: { email: 'approver@agentshield.local', password: config.approverPassword } })
  assert.equal(login.statusCode, 200)
  const headers = { authorization: 'Bearer ' + login.json().token }
  const late = await decide(expiredOnDecision.id, approval, headers)
  assert.equal(late.statusCode, 410)
  assert.equal(late.json().code, 'APPROVAL_EXPIRED')
  assert.equal((await pending(headers)).json().total, 0)
  assert.equal((await decide(expiredOnQueue.id, rejection, headers)).statusCode, 410)
  assert.equal((await status(approved.id)).json().status, 'EXPIRED')
  assert.equal((await status(approved.id)).json().expiresAt, approved.expiresAt)
  assert.equal(database.prepare("SELECT count(*) AS total FROM audit_events WHERE event_type = 'REQUEST_EXPIRED'").get().total, 3)
  assert.equal(database.prepare('SELECT count(*) AS total FROM approvals').get().total, 1)
})

test('concurrent HTTP approval and rejection produce one winner and one conflict', async t => {
  const { app, database, admin, approver, submit, status } = await fixture(t)
  const request = (await submit(proposal(3))).json()
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const send = (body, headers) => fetch(url + '/api/approvals/' + request.id + '/decision', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const responses = await Promise.all([send(approval, admin), send(rejection, approver)])
  assert.deepEqual(responses.map(result => result.status).sort(), [200, 409])
  const winner = await responses.find(result => result.status === 200).json()
  assert.equal((await status(request.id)).json().status, winner.status)
  assert.equal(database.prepare('SELECT count(*) AS total FROM approvals WHERE request_id = ?').get(request.id).total, 1)
  assert.equal(database.prepare("SELECT count(*) AS total FROM audit_events WHERE request_id = ? AND event_type IN ('APPROVAL_GRANTED','APPROVAL_REJECTED')").get(request.id).total, 1)
})

test('an audit write failure rolls back the lifecycle and decision record together', async t => {
  const { database, submit, status, decide } = await fixture(t)
  const request = (await submit(proposal(3))).json()
  database.exec(`
    CREATE TRIGGER test_reject_approval_audit BEFORE INSERT ON audit_events
    WHEN NEW.event_type = 'APPROVAL_GRANTED'
    BEGIN SELECT RAISE(ABORT, 'Synthetic audit write failure'); END;
  `)
  const failed = await decide(request.id, approval)
  assert.equal(failed.statusCode, 500)
  assert.equal(failed.json().code, 'INTERNAL_ERROR')
  assert.equal((await status(request.id)).json().status, 'PENDING')
  assert.equal(database.prepare('SELECT count(*) AS total FROM approvals').get().total, 0)
  database.exec('DROP TRIGGER test_reject_approval_audit')
  assert.equal((await decide(request.id, approval)).statusCode, 200)
})

test('approval fails closed if trusted proposal data no longer matches its hash', async t => {
  const { database, submit, status, decide } = await fixture(t)
  const request = (await submit(proposal(3))).json()
  database.exec('DROP TRIGGER request_immutable')
  database.prepare('UPDATE requests SET params = ? WHERE id = ?').run(JSON.stringify({
    ...proposal(3).params, recipientCount: 99,
  }), request.id)
  assert.equal((await decide(request.id, approval)).statusCode, 500)
  assert.equal((await status(request.id)).json().status, 'PENDING')
  assert.equal(database.prepare('SELECT count(*) AS total FROM approvals').get().total, 0)
})
