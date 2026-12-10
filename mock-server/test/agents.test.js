import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { authenticateAgent } from '../src/auth.js'
import { readConfig } from '../src/config.js'

import { openStore } from '../src/store.js'

function configForTest() {
  return readConfig({
    MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
    MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
    MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
  })
}

async function login(app, role, password) {
  const response = await app.inject({
    method: 'POST', url: '/api/auth/login',
    payload: { email: role + '@agentshield.local', password },
  })
  assert.equal(response.statusCode, 200)
  return 'Bearer ' + response.json().token
}

const statusPath = id => '/api/agents/' + id + '/status'

test('agent routes enforce ADMIN on every method and reject invalid input', async () => {
  const config = configForTest()
  const store = openStore(':memory:', config)
  const app = await createApp(config, store)
  try {
    const admin = await login(app, 'admin', config.adminPassword)
    const approver = await login(app, 'approver', config.approverPassword)
    const id = randomUUID()
    for (const options of [
      { method: 'POST', url: '/api/agents', payload: { name: 'Synthetic agent' } },
      { method: 'GET', url: '/api/agents' },
      { method: 'PATCH', url: statusPath(id), payload: { status: 'DISABLED' } },
    ]) {
      assert.equal((await app.inject(options)).statusCode, 401)
      assert.equal((await app.inject({ ...options, headers: { authorization: approver } })).statusCode, 403)
      assert.equal((await app.inject({ ...options, headers: { 'x-api-key': randomBytes(32).toString('base64url') } })).statusCode, 401)
    }
    const headers = { authorization: admin }
    for (const query of ['?page=-1', '?page=9007199254740993', '?size=101', '?status=unknown', '?page=0&page=1', '?extra=1', '?search=' + 'a'.repeat(101)]) {
      assert.equal((await app.inject({ url: '/api/agents' + query, headers })).statusCode, 400)
    }
    assert.equal((await app.inject({ method: 'POST', url: '/api/agents', headers, payload: { name: 'Agent', permissions: ['*'] } })).statusCode, 400)
    assert.equal((await app.inject({ method: 'PATCH', url: statusPath('bad-id'), headers, payload: { status: 'DISABLED' } })).statusCode, 400)
    assert.equal((await app.inject({ method: 'PATCH', url: statusPath(id), headers, payload: { status: 'UNKNOWN' } })).statusCode, 400)
    assert.equal((await app.inject({ method: 'PATCH', url: statusPath(id), headers, payload: { status: 'DISABLED' } })).statusCode, 404)
  } finally {
    await app.close()
    store.close()
  }
})

test('registration, filtering, key redaction and demo grants persist with append-only audit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'agentshield-m21-'))
  const filename = join(directory, 'mock.sqlite')
  const config = configForTest()
  let store = openStore(filename, config)
  const app = await createApp(config, store)
  let database
  try {
    const headers = { authorization: await login(app, 'admin', config.adminPassword) }
    async function register(name) {
      const res = await app.inject({ method: 'POST', url: '/api/agents', headers, payload: { name } })
      assert.equal(res.statusCode, 201)
      assert.equal(res.headers['cache-control'], 'no-store')
      const result = res.json()
      assert.match(result.apiKey, /^[A-Za-z0-9_-]{43}$/)
      return result
    }
    const ops = await register('Synthetic Operations')
    const observer = await register('Synthetic Observer')
    assert.notEqual(ops.apiKey, observer.apiKey)
    const digest = createHash('sha256').update(ops.apiKey).digest('hex')
    database = new DatabaseSync(filename)
    assert.equal(database.prepare('SELECT COUNT(*) AS total FROM agent_permissions').get().total, 0)
    assert.equal(database.prepare('SELECT key_digest FROM agents WHERE id = ?').get(ops.id).key_digest, digest)

    const listed = await app.inject({ url: '/api/agents?search=SYNTHETIC&size=1&page=0', headers })
    assert.equal(listed.statusCode, 200)
    assert.equal(listed.json().total, 2)
    assert.equal(listed.json().items.length, 1)
    const next = await app.inject({ url: '/api/agents?search=synthetic&size=1&page=1', headers })
    assert.notEqual(listed.json().items[0].id, next.json().items[0].id)
    assert.deepEqual(Object.keys(listed.json().items[0]).sort(), ['agentCode', 'id', 'name', 'status'])
    assert.equal((await app.inject({ url: '/api/agents?search=%25', headers })).json().total, 0)
    assert.equal((await app.inject({ url: '/api/agents?search=' + ops.agentCode.toUpperCase(), headers })).json().total, 1)
    async function setStatus(status) {
      const res = await app.inject({ method: 'PATCH', url: statusPath(ops.id), headers, payload: { status } })
      assert.equal(res.statusCode, 200)
      assert.equal(res.json().status, status)
      assert.equal(Object.hasOwn(res.json(), 'apiKey'), false)
    }
    await setStatus('DISABLED')
    await setStatus('DISABLED')
    assert.equal(authenticateAgent({ 'x-api-key': ops.apiKey }, store).status, 'DISABLED')
    assert.equal((await app.inject({ url: '/api/agents?status=DISABLED', headers })).json().total, 1)
    assert.throws(() => store.provisionDemo(ops.id, new Date().toISOString()), /ACTIVE/)
    await setStatus('ACTIVE')
    assert.equal(store.provisionDemo(ops.id, new Date().toISOString()), 6)
    assert.equal(store.provisionDemo(ops.id, new Date().toISOString()), 0)
    assert.throws(() => store.provisionDemo(observer.id, new Date().toISOString()), /different agent/)
    assert.deepEqual(database.prepare('SELECT DISTINCT agent_id FROM agent_permissions').all().map(row => row.agent_id), [ops.id])
    const audits = database.prepare('SELECT * FROM audit_events ORDER BY rowid').all()
    assert.deepEqual(audits.map(row => row.event_type), [
      'AGENT_REGISTERED', 'AGENT_REGISTERED', 'AGENT_STATUS_CHANGED', 'AGENT_STATUS_CHANGED', 'DEMO_AGENT_PROVISIONED',
    ])
    const auditText = JSON.stringify(audits)
    for (const item of [ops.apiKey, observer.apiKey, digest, ops.name, observer.name, headers.authorization]) {
      assert.equal(auditText.includes(item), false)
    }
    assert.throws(() => database.exec('DELETE FROM audit_events'), /append-only/)
    assert.throws(() => database.exec("UPDATE audit_events SET actor = 'other'"), /append-only/)
    store.close()
    store = undefined
    store = openStore(filename, config)
    assert.equal(authenticateAgent({ 'x-api-key': ops.apiKey }, store).status, 'ACTIVE')
    assert.equal(store.listAgents({ page: 0, size: 20 }).total, 2)
    assert.equal(store.provisionDemo(ops.id, new Date().toISOString()), 0)
  } finally {
    await app.close()
    store?.close()
    database?.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
