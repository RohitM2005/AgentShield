import assert from 'node:assert/strict'
import { argon2Sync, createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config.js'
import { loadContract } from '../src/contract.js'
import { openStore } from '../src/store.js'

const start = Date.parse('2026-12-10T12:00:00Z')
const contract = loadContract()
const examples = [
  ['READ_CUSTOMERS', 'customers-db', { filter: 'INACTIVE', limit: 50, fields: ['customerId', 'segment'] }, 'ALLOW', 65, 'ALLOW_WITH_LOG'],
  ['UPDATE_REPORT', 'quarterly-report', { reportId: 'Q4-2026', section: 'retention', summary: 'Synthetic report update' }, 'ALLOW', 35, 'ALLOW_WITH_LOG'],
  ['DRAFT_EMAIL', 'mail-drafts', { recipient: 'manager@sandbox.local', subject: 'Synthetic quarterly report', body: 'Synthetic draft body' }, 'ALLOW', 5, null],
  ['SEND_BULK_EMAIL', 'bulk-mailer', { campaignId: 'Q4-REACTIVATION', recipientSegment: 'INACTIVE', recipientCount: 250, subject: 'Synthetic quarterly check-in', bodyPreview: 'Synthetic sandbox campaign' }, 'HUMAN_APPROVAL', 75, 'REQUIRE_APPROVAL'],
  ['DELETE_FILE', 'archive-files', { filePath: 'reports/legacy-2024-draft.csv' }, 'HUMAN_APPROVAL', 90, 'REQUIRE_APPROVAL'],
  ['CHANGE_SECURITY_SETTING', 'security-config', { settingKey: 'mfa.required', newValue: 'false' }, 'BLOCK', null, 'BLOCK'],
]
const proposal = ([action, resource, params]) => ({ action, resource, params, reason: 'Isolated synthetic demo' })

async function isolated(t) {
  const cfg = readConfig({
    MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
    MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
    MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
  })
  const folder = mkdtempSync(join(tmpdir(), 'agentshield-m4-'))
  const filename = join(folder, 'mock.sqlite')
  const store = openStore(filename, cfg)
  const db = new DatabaseSync(filename)
  let now = start
  const app = await createApp(cfg, store, () => now)
  t.after(async () => {
    await app.close()
    db.close()
    store.close()
    rmSync(folder, { recursive: true, force: true })
  })
  async function call(operationId, { headers = {}, params = {}, query = '', payload, expect = 200 } = {}) {
    const route = contract.get(operationId)
    const url = route.path.replace(/\{([^}]+)\}/g, (_match, name) => params[name]) + query
    const response = await app.inject({ method: route.method, url, headers, payload })
    assert.equal(response.statusCode, expect, operationId)
    const body = response.json()
    assert.equal(route.responses.get(expect)?.(body), true, operationId + ' response schema')
    return { body, headers: response.headers }
  }
  async function login(role) {
    const { body } = await call('loginUser', { payload: {
      email: role + '@agentshield.local',
      password: role === 'admin' ? cfg.adminPassword : cfg.approverPassword,
    } })
    return { authorization: 'Bearer ' + body.token }
  }
  const admin = await login('admin')
  const approver = await login('approver')
  const register = name => call('registerAgent', { headers: admin, payload: { name }, expect: 201 })
  return { app, cfg, db, filename, store, admin, approver, call, register, login, time(value) { now = value } }
}

const agentHeaders = key => ({ 'x-api-key': key })

test('M4 isolated six-scenario loopback run exercises all 13 operations and reconciles effects, audit and stats', async t => {
  const { app, call, register, store, db, admin, approver } = await isolated(t)
  const { body: operator } = await register('Synthetic Operations Assistant')
  const { body: observer } = await register('Synthetic Observer')
  store.provisionDemo(operator.id, new Date(start).toISOString())
  const headers = agentHeaders(operator.apiKey)
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  assert.equal(app.server.address().address, '127.0.0.1')
  const covered = new Set(['loginUser', 'registerAgent'])
  async function http(operation, options = {}) {
    const { headers = {}, params = {}, query = '', payload, expect = 200 } = options
    const route = contract.get(operation)
    const path = route.path.replace(/\{([^}]+)\}/g, (_match, key) => params[key])
    const res = await fetch(url + path + query, {
      method: route.method,
      headers: payload ? { ...headers, 'content-type': 'application/json' } : headers,
      body: payload ? JSON.stringify(payload) : undefined,
    })
    assert.equal(res.status, expect, operation)
    const body = await res.json()
    assert.equal(route.responses.get(expect)?.(body), true, operation + ' response schema')
    covered.add(operation)
    return body
  }
  assert.deepEqual(await http('getDashboardStats', { headers: admin }), {
    totalRequests: 0, allowed: 0, blocked: 0, pending: 0, executed: 0, riskDistribution: { low: 0, medium: 0, high: 0 },
  })
  await http('updateAgentStatus', { headers: admin, params: { id: observer.id }, payload: { status: 'DISABLED' } })
  assert.equal((await http('listAgents', { headers: admin, query: '?status=DISABLED' })).total, 1)
  await http('updateAgentStatus', { headers: admin, params: { id: observer.id }, payload: { status: 'ACTIVE' } })
  const policies = await http('listPolicies', { headers: admin })
  assert.equal(policies.total, 5)
  const byAction = new Map(policies.items.map(p => [p.actionType, p.effect]))
  const effects = db.prepare('SELECT count(*) AS total FROM sandbox_effects WHERE request_id = ?')
  const ids = []
  const explanations = [/medium-risk/, /medium-risk/, /Low risk/, /policy requires/, /policy requires/, /mandatory BLOCK/]
  for (const [index, sample] of examples.entries()) {
    const [action, , , decision, score, policy] = sample
    const record = await http('submitActionRequest', { headers, payload: proposal(sample), expect: 201 })
    ids.push(record.id)
    assert.equal(record.agentId, operator.id)
    assert.equal(record.decision, decision)
    assert.equal(record.riskScore, score)
    assert.equal(db.prepare('SELECT score FROM resources WHERE action = ?').get(action).score, score ?? 95)
    assert.match(record.explanation, explanations[index])
    assert.equal(byAction.get(action) ?? null, policy)
    const params = { id: record.id }
    let final = 'BLOCKED'
    if (decision === 'ALLOW') assert.equal(record.status, 'ALLOWED')
    if (decision === 'HUMAN_APPROVAL') {
      assert.equal(record.status, 'PENDING')
      assert.equal(Date.parse(record.expiresAt) - Date.parse(record.createdAt), 15 * 60 * 1000)
      assert.equal((await http('listPendingRequests', { headers: approver })).items.some(r => r.id === record.id), true)
      const result = await http('decideApproval', { headers: approver, params: { requestId: record.id },
        payload: { decision: index === 3 ? 'APPROVE' : 'REJECT', comment: 'Reviewed the synthetic fixture' } })
      final = index === 3 ? 'APPROVED' : 'REJECTED'
      assert.equal(result.status, final)
      assert.equal(result.expiresAt, record.expiresAt)
      assert.equal(effects.get(record.id).total, 0, 'Human decision created no effect')
    }
    if (decision === 'ALLOW' || final === 'APPROVED') {
      const done = await http('executeApprovedRequest', { headers, payload: { requestId: record.id } })
      assert.equal(done.status, 'EXECUTED')
      assert.equal(done.result.simulated, true)
      final = 'EXECUTED'
    } else {
      await http('executeApprovedRequest', { headers, payload: { requestId: record.id }, expect: 409 })
    }
    assert.equal((await http('getOwnRequestStatus', { headers, params })).status, final)
    assert.equal(effects.get(record.id).total, final === 'EXECUTED' ? 1 : 0)
    const audit = await http('listAuditEvents', { headers: admin, query: '?requestId=' + record.id })
    assert.equal(audit.items.every(event => event.requestId === record.id && Date.parse(event.createdAt) === start), true)
    assert.equal(audit.items.find(event => event.eventType === 'REQUEST_DECIDED').actor, operator.id)
  }
  assert.equal((await http('listRequests', { headers: admin })).total, 6)
  assert.equal((await http('listPendingRequests', { headers: admin })).total, 0)
  assert.deepEqual(await http('getDashboardStats', { headers: admin }), {
    totalRequests: 6, allowed: 3, blocked: 1, pending: 0, executed: 4, riskDistribution: { low: 1, medium: 2, high: 2 },
  })
  assert.equal(db.prepare('SELECT count(*) AS total FROM sandbox_effects').get().total, 4)
  assert.equal(db.prepare("SELECT deleted FROM sandbox_archive WHERE file_path = 'reports/legacy-2024-draft.csv'").get().deleted, 0)
  assert.equal(db.prepare("SELECT value FROM sandbox_settings WHERE setting_key = 'mfa.required'").get().value, 'true')
  assert.equal(covered.size, 13)
  // Keep the Observer challenge outside the six-request dashboard snapshot.
  const denied = await call('submitActionRequest', { headers: agentHeaders(observer.apiKey),
    payload: proposal(examples[0]), expect: 201 })
  assert.equal(denied.body.status, 'BLOCKED')
  await call('executeApprovedRequest', { headers: agentHeaders(observer.apiKey), payload: { requestId: denied.body.id }, expect: 409 })
  await call('executeApprovedRequest', { headers: agentHeaders(observer.apiKey), payload: { requestId: ids[0] }, expect: 403 })
  assert.equal(effects.get(denied.body.id).total, 0)
})

test('M4 authorization matrix checks every protected route and rejects credential substitution', async t => {
  const { call, register, admin, approver, time, db } = await isolated(t)
  const { body: agent } = await register('Matrix synthetic agent')
  const key = agentHeaders(agent.apiKey)
  const id = randomUUID()
  const humanRoutes = [
    ['registerAgent', { payload: { name: 'Unavailable' } }],
    ['listAgents', {}],
    ['updateAgentStatus', { params: { id: agent.id }, payload: { status: 'DISABLED' } }],
    ['listRequests', {}], ['listPolicies', {}], ['listAuditEvents', {}], ['getDashboardStats', {}],
    ['listPendingRequests', {}, 200],
    ['decideApproval', { params: { requestId: id }, payload: { decision: 'APPROVE', comment: 'Synthetic comment' } }, 404],
  ]
  const segments = admin.authorization.split('.')
  const signature = segments[2]
  const tampered = { authorization: [segments[0], segments[1], (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.') }
  for (const [name, args, allowed] of humanRoutes) {
    for (const headers of [{}, key, { authorization: 'Bearer invalid' }, tampered]) {
      const res = await call(name, { ...args, headers, expect: 401 })
      assert.deepEqual(res.body, { code: 'UNAUTHORIZED', message: 'Missing or invalid credentials' })
    }
    await call(name, { ...args, headers: approver, expect: allowed ?? 403 })
  }
  for (const [name, args] of [
    ['submitActionRequest', { payload: proposal(examples[0]) }],
    ['getOwnRequestStatus', { params: { id } }],
    ['executeApprovedRequest', { payload: { requestId: id } }],
  ]) {
    for (const headers of [{}, admin, approver, agentHeaders(randomBytes(32).toString('base64url'))]) {
      await call(name, { ...args, headers, expect: 401 })
    }
  }
  time(start + 15 * 60 * 1000)
  for (const [name, args] of humanRoutes) await call(name, { ...args, headers: admin, expect: 401 })
  assert.equal(db.prepare('SELECT count(*) AS total FROM requests').get().total, 0)
  assert.equal(db.prepare('SELECT status FROM agents WHERE id = ?').get(agent.id).status, 'ACTIVE')
  assert.equal(db.prepare('SELECT count(*) AS total FROM sandbox_effects').get().total, 0)
})

test('M4 credential storage and redaction retain digests and hashes rather than raw credentials', async t => {
  const { call, register, cfg, admin, db, filename } = await isolated(t)
  const first = await register('Credential check one')
  const second = await register('Credential check two')
  assert.equal(first.headers['cache-control'], 'no-store')
  const keys = [first.body.apiKey, second.body.apiKey]
  assert.equal(keys.every(key => /^[A-Za-z0-9_-]{43}$/.test(key)), true)
  assert.equal(new Set(keys).size, 2)
  const digests = db.prepare('SELECT key_digest FROM agents ORDER BY key_digest').all().map(row => row.key_digest)
  assert.equal(digests.every(digest => /^[0-9a-f]{64}$/.test(digest)), true)
  assert.deepEqual(digests, keys.map(key => createHash('sha256').update(key).digest('hex')).sort())
  const users = db.prepare('SELECT role, password_hash FROM users').all()
  const salts = new Set()
  for (const user of users) {
    const password = user.role === 'ADMIN' ? cfg.adminPassword : cfg.approverPassword
    const [salt, hash] = user.password_hash.split(':')
    assert.match(salt, /^[0-9a-f]{32}$/)
    salts.add(salt)
    const derived = argon2Sync('argon2id', { message: Buffer.from(password), nonce: Buffer.from(salt, 'hex'),
      memory: 19456, passes: 2, parallelism: 1, tagLength: 32 })
    assert.equal(derived.toString('hex') === hash, true)
  }
  assert.equal(salts.size, 2)
  const audit = await call('listAuditEvents', { headers: admin })
  const agents = await call('listAgents', { headers: admin })
  const loginDenial = await call('loginUser', { payload: { email: 'admin@agentshield.local', password: 'Invalid synthetic password' }, expect: 401 })
  const combined = JSON.stringify([audit.body, agents.body, loginDenial.body])
  const raw = [...keys, admin.authorization.slice(7), cfg.jwtSecret, cfg.adminPassword, cfg.approverPassword]
  assert.equal(raw.every(value => !readFileSync(filename).includes(value)), true)
  assert.equal([...raw, ...digests, ...users.map(row => row.password_hash)].every(value => !combined.includes(value)), true)
})

test('M4 input boundaries reject malformed and spoofed writes and treat search punctuation literally', async t => {
  const { app, call, register, db, admin, approver, cfg } = await isolated(t)
  const special = "Synthetic '%' OR 1=1 --"
  const { body: agent } = await register(special)
  const key = agentHeaders(agent.apiKey)
  const lookup = await call('listAgents', { headers: admin, query: '?search=' + encodeURIComponent(special) })
  assert.equal(lookup.body.total, 1)
  assert.equal(lookup.body.items[0].id, agent.id)
  for (const name of ['listAgents', 'listRequests', 'listPendingRequests', 'listAuditEvents']) {
    for (const query of ['?page=-1', '?size=0', '?size=101', '?page=0&page=1', '?search=' + 'x'.repeat(101)]) {
      await call(name, { headers: admin, query, expect: 400 })
    }
  }
  await call('loginUser', { query: '?unsupported=true',
    payload: { email: 'admin@agentshield.local', password: cfg.adminPassword }, expect: 400 })
  for (const payload of ['{', '{"action":"READ_CUSTOMERS","action":"DRAFT_EMAIL"}', '{"x":"' + 'x'.repeat(17000) + '"}']) {
    await call('submitActionRequest', { headers: { ...key, 'content-type': 'application/json' }, payload, expect: 400 })
  }
  const valid = proposal(examples[0])
  for (const overrides of [{ resource: 'mail-drafts' }, { params: { filter: 'ACTIVE', limit: '2' } },
    { agentId: randomUUID() }, { riskScore: 1 }, { decision: 'ALLOW' }, { status: 'APPROVED' }]) {
    await call('submitActionRequest', { headers: key, payload: { ...valid, ...overrides }, expect: 400 })
  }
  await call('updateAgentStatus', { headers: admin, params: { id: 'malformed' }, payload: { status: 'DISABLED' }, expect: 400 })
  await call('decideApproval', { headers: approver, params: { requestId: randomUUID() },
    payload: { decision: 'APPROVE', comment: 'Synthetic', reviewerId: randomUUID() }, expect: 400 })
  await call('executeApprovedRequest', { headers: key, payload: { requestId: 'invalid' }, expect: 400 })
  await call('executeApprovedRequest', { headers: key, payload: { requestId: randomUUID(), params: valid.params }, expect: 400 })
  const rejected = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'http://127.0.0.1:5173' } })
  assert.equal(rejected.statusCode, 403)
  assert.equal(rejected.headers['access-control-allow-origin'], undefined)
  for (const table of ['requests', 'approvals', 'executions', 'sandbox_effects']) {
    assert.equal(db.prepare('SELECT count(*) AS total FROM ' + table).get().total, 0)
  }
  assert.equal(db.prepare('SELECT status FROM agents WHERE id = ?').get(agent.id).status, 'ACTIVE')
})
