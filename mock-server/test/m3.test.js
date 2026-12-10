import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config.js'
import { openStore } from '../src/store.js'

const start = Date.parse('2026-12-10T12:00:00Z')
const deadline = start + 15 * 60 * 1000
const payloads = {
  read: ['READ_CUSTOMERS', 'customers-db', { filter: 'ACTIVE', limit: 2, fields: ['customerId'] }],
  report: ['UPDATE_REPORT', 'quarterly-report', { reportId: 'mock-q4', section: 'Summary', summary: 'Synthetic report' }],
  draft: ['DRAFT_EMAIL', 'mail-drafts', { recipient: 'person@sandbox.local', subject: 'Demo', body: 'Synthetic draft' }],
  bulk: ['SEND_BULK_EMAIL', 'bulk-mailer', { campaignId: 'demo', recipientSegment: 'INACTIVE', recipientCount: 2, subject: 'Demo', bodyPreview: 'Synthetic message' }],
  archive: ['DELETE_FILE', 'archive-files', { filePath: 'reports/demo.csv' }],
  block: ['CHANGE_SECURITY_SETTING', 'security-config', { settingKey: 'mfa.required', newValue: 'false' }],
}

async function setup(t) {
  const cfg = readConfig({
    MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
    MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
    MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
  })
  const directory = mkdtempSync(join(tmpdir(), 'agentshield-m3-'))
  const file = join(directory, 'mock.sqlite')
  const store = openStore(file, cfg)
  const db = new DatabaseSync(file)
  let now = start
  const app = await createApp(cfg, store, () => now)
  t.after(async () => {
    await app.close()
    db.close()
    store.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const request = (url, headers, payload) => app.inject({
    url, headers, ...(payload && { method: 'POST', payload }),
  })
  async function login(role) {
    const response = await request('/api/auth/login', {}, {
      email: role + '@agentshield.local',
      password: role === 'admin' ? cfg.adminPassword : cfg.approverPassword,
    })
    assert.equal(response.statusCode, 200)
    return { authorization: 'Bearer ' + response.json().token }
  }
  const admin = await login('admin')
  const reviewer = await login('approver')
  async function register(name) {
    const res = await request('/api/agents', admin, { name })
    assert.equal(res.statusCode, 201)
    return res.json()
  }
  const agent = await register('M3 Synthetic Operator')
  const other = await register('M3 Synthetic Observer')
  store.provisionDemo(agent.id, new Date(now).toISOString())
  const key = { 'x-api-key': agent.apiKey }
  async function propose(kind, overrides = {}) {
    const [action, resource, params] = payloads[kind]
    const response = await request('/api/requests', key, { action, resource, params, reason: 'Synthetic M3 test', ...overrides })
    assert.equal(response.statusCode, 201)
    return response.json()
  }
  const decide = (id, decision = 'APPROVE', comment = 'Reviewed synthetic request') => (
    request('/api/approvals/' + id + '/decision', reviewer, { decision, comment })
  )
  return { app, db, store, file, cfg, agent, other, key, admin, reviewer, request, login, propose, decide,
    run: (id, headers = key, extra = {}) => request('/api/executions', headers, { requestId: id, ...extra }),
    setTime(value) { now = value } }
}

function state(db, id) {
  return db.prepare('SELECT status FROM requests WHERE id = ?').get(id).status
}

function count(db, table, id) {
  return db.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE request_id = ?').get(id).n
}

test('all permitted synthetic handlers execute through HTTP and write one effect each', async t => {
  const { db, propose, decide, run } = await setup(t)
  for (const [kind, effectType] of [
    ['read', 'SANDBOX_DB_READ'], ['report', 'SANDBOX_FILE_WRITE'], ['draft', 'SANDBOX_EMAIL_DRAFT'],
    ['bulk', 'SANDBOX_OUTBOX_SEND'], ['archive', 'SANDBOX_FILE_DELETE'],
  ]) {
    const request = await propose(kind)
    if (request.status === 'PENDING') assert.equal((await decide(request.id)).statusCode, 200)
    const response = await run(request.id)
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().status, 'EXECUTED')
    assert.equal(response.json().result.effectType, effectType)
    assert.equal(response.json().result.simulated, true)
    assert.equal(count(db, 'sandbox_effects', request.id), 1)
    assert.equal(state(db, request.id), 'EXECUTED')
    assert.equal((await run(request.id)).statusCode, 409)
    assert.equal(count(db, 'sandbox_effects', request.id), 1)
  }
  assert.equal(db.prepare("SELECT summary FROM sandbox_report_sections WHERE report_id = 'mock-q4'").get().summary, 'Synthetic report')
  assert.equal(db.prepare("SELECT deleted FROM sandbox_archive WHERE file_path = 'reports/demo.csv'").get().deleted, 1)
})

test('execution denies unauthenticated, foreign, disabled and currently unauthorized agents', async t => {
  const { app, db, agent, other, admin, propose, run } = await setup(t)
  const request = await propose('read')
  for (const headers of [{}, admin, { 'x-api-key': randomBytes(32).toString('base64url') }]) {
    assert.equal((await run(request.id, headers)).statusCode, 401)
  }
  assert.equal((await run(request.id, { 'x-api-key': other.apiKey })).statusCode, 403)
  assert.equal((await run(randomUUID())).statusCode, 404)
  const setAgent = status => app.inject({ method: 'PATCH', url: '/api/agents/' + agent.id + '/status',
    headers: admin, payload: { status } })
  assert.equal((await setAgent('DISABLED')).statusCode, 200)
  assert.equal((await run(request.id)).statusCode, 403)
  assert.equal((await setAgent('ACTIVE')).statusCode, 200)
  db.prepare("DELETE FROM agent_permissions WHERE agent_id = ? AND resource_id = 'customers-db'").run(agent.id)
  assert.equal((await run(request.id)).statusCode, 403)
  db.prepare("INSERT INTO agent_permissions VALUES (?, 'customers-db')").run(agent.id)
  db.prepare("INSERT INTO policies VALUES (?, 'New approval', 'READ_CUSTOMERS', 'PUBLIC', 'REQUIRE_APPROVAL', 1)").run(randomUUID())
  assert.equal((await run(request.id)).statusCode, 409)
  db.prepare("INSERT INTO policies VALUES (?, 'New mandatory block', 'READ_CUSTOMERS', 'PUBLIC', 'BLOCK', 1)").run(randomUUID())
  assert.equal((await run(request.id)).statusCode, 403)
  assert.equal(count(db, 'sandbox_effects', request.id), 0)
  assert.equal(count(db, 'executions', request.id), 0)
})

test('execution refuses blocked, pending, rejected and expired states and replacement fields', async t => {
  const { db, propose, decide, run, setTime } = await setup(t)
  const blocked = await propose('block')
  const pending = await propose('bulk')
  const rejected = await propose('archive')
  const approved = await propose('bulk')
  await decide(rejected.id, 'REJECT')
  await decide(approved.id)
  for (const request of [blocked, pending, rejected]) assert.equal((await run(request.id)).statusCode, 409)
  for (const extra of [{ action: 'READ_CUSTOMERS' }, { resource: 'customers-db' }, { params: {} }, { agentId: randomUUID() }, { decision: 'ALLOW' }]) {
    assert.equal((await run(approved.id, undefined, extra)).statusCode, 400)
  }
  setTime(deadline)
  for (const request of [pending, approved]) {
    assert.equal((await run(request.id)).statusCode, 410)
    assert.equal((await run(request.id)).statusCode, 410)
    assert.equal(state(db, request.id), 'EXPIRED')
  }
  for (const request of [blocked, pending, rejected, approved]) assert.equal(count(db, 'sandbox_effects', request.id), 0)
  assert.equal(db.prepare("SELECT value FROM sandbox_settings WHERE setting_key = 'mfa.required'").get().value, 'true')
})

test('altered request data and reused approval hashes fail closed', async t => {
  const { db, propose, decide, run } = await setup(t)
  const altered = await propose('read')
  const one = await propose('bulk')
  const two = await propose('bulk')
  await decide(one.id)
  await decide(two.id)
  db.exec('DROP TRIGGER request_immutable')
  db.prepare("UPDATE requests SET params = '{}' WHERE id = ?").run(altered.id)
  db.exec('DROP TRIGGER approval_no_update')
  db.prepare('UPDATE approvals SET request_hash = (SELECT request_hash FROM approvals WHERE request_id = ?) WHERE request_id = ?')
    .run(one.id, two.id)
  for (const request of [altered, two]) {
    assert.equal((await run(request.id)).statusCode, 500)
    assert.equal(count(db, 'sandbox_effects', request.id), 0)
    assert.equal(count(db, 'executions', request.id), 0)
  }
})

test('concurrent HTTP claims leave a single execution, effect and success audit', async t => {
  const { app, db, key, propose } = await setup(t)
  const request = await propose('draft')
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const send = () => fetch(url + '/api/executions', {
    method: 'POST', headers: { ...key, 'content-type': 'application/json' }, body: JSON.stringify({ requestId: request.id }),
  })
  const results = await Promise.all([send(), send()])
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
  assert.equal(count(db, 'executions', request.id), 1)
  assert.equal(count(db, 'sandbox_effects', request.id), 1)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE request_id = ? AND event_type = 'REQUEST_EXECUTED'").get(request.id).n, 1)
})

test('known sandbox failure returns FAILED while audit failures roll back the affected transaction', async t => {
  const { db, propose, decide, run } = await setup(t)
  const missing = await propose('archive', { params: { filePath: 'reports/missing.csv' } })
  await decide(missing.id)
  const failure = await run(missing.id)
  assert.equal(failure.statusCode, 200)
  assert.equal(failure.json().status, 'FAILED')
  assert.equal(failure.json().error.retryable, false)
  assert.equal((await run(missing.id)).statusCode, 409)
  assert.equal(count(db, 'sandbox_effects', missing.id), 0)
  assert.equal(state(db, missing.id), 'FAILED')
  for (const [event, expectedState, expectedClaims] of [
    ['EXECUTION_CLAIMED', 'ALLOWED', 0], ['REQUEST_EXECUTED', 'EXECUTING', 1],
  ]) {
    const report = await propose('report')
    db.exec(`CREATE TRIGGER test_audit_fail BEFORE INSERT ON audit_events WHEN NEW.event_type = '${event}'
      BEGIN SELECT RAISE(ABORT, 'Synthetic audit failure'); END;`)
    assert.equal((await run(report.id)).statusCode, 500)
    db.exec('DROP TRIGGER test_audit_fail')
    assert.equal(state(db, report.id), expectedState)
    assert.equal(count(db, 'executions', report.id), expectedClaims)
    assert.equal(count(db, 'sandbox_effects', report.id), 0)
    if (expectedClaims) assert.equal((await run(report.id)).statusCode, 409)
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sandbox_report_sections').get().n, 0)
})

test('interrupted processes leave committed claims unresolved and roll back uncommitted effects on reopen', async t => {
  const { cfg, file, agent, propose } = await setup(t)
  const storeUrl = new URL('../src/store.js', import.meta.url).href
  const crash = `
    import { readFileSync } from 'node:fs'
    import { DatabaseSync } from 'node:sqlite'
    import { openStore } from ${JSON.stringify(storeUrl)}
    const {file, cfg, id, agent, part} = JSON.parse(readFileSync(0, 'utf8'))
    const store = openStore(file, cfg)
    const claim = store.claimExecution(id, agent, () => ${start})
    if (part === 'effect') {
      const db = new DatabaseSync(file)
      db.exec('BEGIN IMMEDIATE')
      db.prepare("INSERT INTO sandbox_effects VALUES (?, 'SANDBOX_EMAIL_DRAFT', '{}')").run(id)
    }
    if (part === 'committed') store.completeExecution(claim, () => ${start})
    process.exit(37)
  `
  for (const part of ['claim', 'effect', 'committed']) {
    const request = await propose('draft')
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', crash],
      { input: JSON.stringify({ file, cfg, id: request.id, agent: agent.id, part }), timeout: 10000 })
    assert.equal(child.status, 37)
    const reopened = openStore(file, cfg)
    const db = new DatabaseSync(file)
    try {
      assert.equal(reopened.getOwnedRequest(request.id, agent.id, start).status,
        part === 'committed' ? 'EXECUTED' : 'EXECUTING')
      assert.throws(() => reopened.claimExecution(request.id, agent.id, () => start), { statusCode: 409 })
      assert.equal(count(db, 'executions', request.id), 1)
      assert.equal(count(db, 'sandbox_effects', request.id), part === 'committed' ? 1 : 0)
    } finally {
      db.close()
      reopened.close()
    }
  }
})

test('ADMIN audit pagination, filtering and redaction use persisted events', async t => {
  const { admin, reviewer, key, request, propose, decide, run } = await setup(t)
  for (const headers of [{}, key]) assert.equal((await request('/api/audit', headers)).statusCode, 401)
  assert.equal((await request('/api/audit', reviewer)).statusCode, 403)
  const marker = randomBytes(16).toString('hex')
  const item = await propose('bulk', { reason: marker, params: { ...payloads.bulk[2], bodyPreview: marker } })
  await decide(item.id, 'APPROVE', marker)
  await run(item.id)
  const all = await request('/api/audit?requestId=' + item.id, admin)
  assert.equal(all.statusCode, 200)
  assert.equal(all.json().total, 4)
  assert.deepEqual(all.json().items.map(event => event.eventType),
    ['REQUEST_EXECUTED', 'EXECUTION_CLAIMED', 'APPROVAL_GRANTED', 'REQUEST_DECIDED'])
  const page = await request('/api/audit?size=1&page=1&requestId=' + item.id, admin)
  assert.equal(page.json().total, 4)
  assert.equal(page.json().items[0].eventType, 'EXECUTION_CLAIMED')
  const searched = await request('/api/audit?eventType=APPROVAL_GRANTED&search=approval', admin)
  assert.equal(searched.json().total, 1)
  assert.equal(all.body.includes(marker), false)
  assert.equal(all.body.includes(key['x-api-key']), false)
  assert.equal(all.body.includes(admin.authorization), false)
  assert.equal((await request('/api/audit?requestId=invalid', admin)).statusCode, 400)
})

test('dashboard uses persisted decisions, execution outcomes and expiry in the same snapshot', async t => {
  const { admin, reviewer, key, request, login, propose, decide, run, db, setTime } = await setup(t)
  const url = '/api/dashboard/stats'
  assert.equal((await request(url, key)).statusCode, 401)
  assert.equal((await request(url, reviewer)).statusCode, 403)
  assert.deepEqual((await request(url, admin)).json(), {
    totalRequests: 0, allowed: 0, blocked: 0, pending: 0, executed: 0, riskDistribution: { low: 0, medium: 0, high: 0 },
  })
  const read = await propose('read')
  const bulk = await propose('bulk')
  const archive = await propose('archive', { params: { filePath: 'reports/missing.csv' } })
  await propose('draft')
  await propose('block')
  await decide(archive.id)
  await run(archive.id)
  await run(read.id)
  const counts = { totalRequests: 5, allowed: 2, blocked: 1, pending: 1, executed: 1,
    riskDistribution: { low: 1, medium: 1, high: 2 } }
  assert.deepEqual((await request(url, admin)).json(), counts)
  setTime(deadline)
  assert.deepEqual((await request(url, await login('admin'))).json(), { ...counts, pending: 0 })
  assert.equal(state(db, bulk.id), 'EXPIRED')
})
