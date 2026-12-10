import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { authenticateAgent, createHumanAuth, newAgentCredential } from '../src/auth.js'
import { readConfig } from '../src/config.js'
import { loadContract } from '../src/contract.js'
import { parseStrictJson } from '../src/json.js'
import { requestHash } from '../src/request-hash.js'
import { openStore } from '../src/store.js'

const env = {
  MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
  MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
  MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
}
const config = readConfig(env)
const credentials = { email: 'admin@agentshield.local', password: config.adminPassword }

test('real loopback listener, exact CORS and login contract', async t => {
  const store = openStore(':memory:', config)
  t.after(() => store.close())
  const app = await createApp(config, store)
  t.after(() => app.close())
  const url = await app.listen({ host: config.host, port: 0 })
  assert.equal(app.server.address().address, '127.0.0.1')
  const login = (body, origin = config.origin) => fetch(url + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body,
  })
  const preflight = await fetch(url + '/api/auth/login', {
    method: 'OPTIONS', headers: { Origin: config.origin, 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), config.origin)
  const accepted = await login(JSON.stringify(credentials))
  assert.equal(accepted.status, 200)
  assert.equal(accepted.headers.get('cache-control'), 'no-store')
  assert.equal((await accepted.json()).user.role, 'ADMIN')
  const deniedOrigin = await login(JSON.stringify(credentials), 'http://127.0.0.1:5173')
  assert.equal(deniedOrigin.status, 403)
  assert.equal(deniedOrigin.headers.get('access-control-allow-origin'), null)
  assert.equal((await login(JSON.stringify({ ...credentials, password: 'invalid password' }))).status, 401)
  assert.equal((await login(JSON.stringify({ ...credentials, role: 'ADMIN' }))).status, 400)
  assert.equal((await login('{"email":"x","email":"y","password":"z"}')).status, 400)
  assert.equal((await fetch(url + '/api/unsupported')).status, 404)
})

test('JWT signature, expiry and role enforcement use saved user roles', async t => {
  const store = openStore(':memory:', config)
  t.after(() => store.close())
  let time = Date.now()
  const auth = createHumanAuth(store, config.jwtSecret, () => time)
  const user = await auth.login('approver@agentshield.local', config.approverPassword)
  const header = 'Bearer ' + user.token
  assert.equal((await auth.requireHuman(header, ['ADMIN', 'APPROVER'])).role, 'APPROVER')
  await assert.rejects(auth.requireHuman(header, ['ADMIN']), { statusCode: 403 })
  const [jwtHeader, jwtPayload, signature] = user.token.split('.')
  const alteredSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)
  await assert.rejects(auth.requireHuman('Bearer ' + [jwtHeader, jwtPayload, alteredSignature].join('.'), ['APPROVER']), { statusCode: 401 })
  time = Date.parse(user.expiresAt)
  await assert.rejects(auth.requireHuman(header, ['APPROVER']), { statusCode: 401 })
})

test('SQLite reopens existing records and agent identity follows the key digest', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'agentshield-m1-'))
  const filename = join(directory, 'test.sqlite')
  const { key, digest } = newAgentCredential()
  const id = randomUUID()
  let store
  try {
    store = openStore(filename, config)
    const before = store.userByEmail.get(credentials.email)
    store.insertAgent.run(id, 'M1TEST', 'Synthetic Test Agent', 'ACTIVE', digest)
    store.close()
    store = undefined
    store = openStore(filename, config)
    assert.deepEqual(store.userByEmail.get(credentials.email), before)
    const identity = authenticateAgent({ 'x-api-key': key }, store)
    assert.equal(identity.id, id)
    assert.equal(Object.hasOwn(identity, 'key_digest'), false)
    assert.throws(() => authenticateAgent({ 'x-api-key': newAgentCredential().key }, store), { statusCode: 401 })
    assert.throws(() => authenticateAgent({ authorization: 'Bearer example' }, store), { statusCode: 401 })
  } finally {
    store?.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('strict JSON and OpenAPI retain data and reject unexpected fields', () => {
  assert.deepEqual(parseStrictJson(Buffer.from('{"a":[true,null,2],"word":"café"}')), { a: [true, null, 2], word: 'café' })
  assert.throws(() => parseStrictJson(Buffer.from(String.raw`{"a":{"b":1,"\u0062":2}}`)), { statusCode: 400 })
  assert.throws(() => parseStrictJson(Buffer.from(String.raw`{"a":"\ud800"}`)), { statusCode: 400 })
  assert.throws(() => parseStrictJson(Buffer.from([0xff])), { statusCode: 400 })
  const contract = loadContract()
  assert.equal(contract.size, 13)
  const proposal = contract.get('submitActionRequest').validateBody
  const body = { action: 'READ_CUSTOMERS', resource: 'customers-db', params: { filter: 'ACTIVE', limit: 2 }, reason: 'Synthetic demo' }
  assert.equal(proposal(body), true)
  assert.equal(proposal({ ...body, riskScore: 0 }), false)
  assert.equal(proposal({ ...body, resource: 'mail-drafts' }), false)
  assert.equal(proposal({ ...body, params: { ...body.params, limit: '2' } }), false)
})

test('RFC 8785 request hashes match both architecture vectors', () => {
  const actor = { requestId: '33333333-3333-4333-8333-333333333333', agentId: '22222222-2222-4222-8222-222222222222' }
  const read = { ...actor, action: 'READ_CUSTOMERS', resource: 'customers-db', params: { limit: 2, filter: 'ACTIVE', fields: ['segment', 'name'] } }
  assert.equal(requestHash(read), '9b1ae831e668e6ccea3f310ce8fbf418fcc9395da86dbac4aa8345f734cb0cd2')
  const update = { ...actor, action: 'UPDATE_REPORT', resource: 'quarterly-report', params: { reportId: 'Q4-2026', section: 'totals', summary: 'Café "A"' } }
  assert.equal(requestHash(update), '13b7b25294d09726c56805307f32eb93c8f6592c4920daa5fa04296cba010b30')
})
