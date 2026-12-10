import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { readConfig } from '../src/config.js'

test('configuration permits only the documented loopback development setup', () => {
  const env = {
    MOCK_JWT_SECRET: randomBytes(32).toString('hex'),
    MOCK_ADMIN_PASSWORD: randomBytes(16).toString('hex'),
    MOCK_APPROVER_PASSWORD: randomBytes(16).toString('hex'),
  }
  const config = readConfig(env)
  assert.equal(config.host, '127.0.0.1')
  assert.equal(config.port, 8081)
  assert.equal(config.origin, 'http://localhost:5173')
  for (const overrides of [
    { MOCK_HOST: '0.0.0.0' }, { CORS_ALLOWED_ORIGIN: '*' }, { MOCK_PORT: '80' },
    { MOCK_JWT_SECRET: 'short' }, { NODE_ENV: 'production' }, { APPROVAL_EXPIRY_MINUTES: '5' },
    { MOCK_APPROVER_PASSWORD: env.MOCK_ADMIN_PASSWORD },
  ]) assert.throws(() => readConfig({ ...env, ...overrides }))
})
