export const HOST = '127.0.0.1'
export const ORIGIN = 'http://localhost:5173'

export function readConfig(env = process.env) {
  if (env.NODE_ENV === 'production') throw new Error('Mock server is development only')
  if ((env.MOCK_HOST ?? HOST) !== HOST) throw new Error('MOCK_HOST must be 127.0.0.1')
  if ((env.CORS_ALLOWED_ORIGIN ?? ORIGIN) !== ORIGIN) throw new Error('Unexpected CORS origin')
  if ((env.MOCK_PORT ?? '8081') !== '8081') throw new Error('MOCK_PORT must be 8081')
  if ((env.APPROVAL_EXPIRY_MINUTES ?? '15') !== '15') throw new Error('Approval window must be 15 minutes')

  const jwtSecret = env.MOCK_JWT_SECRET ?? ''
  if (!/^[0-9a-f]{64}$/i.test(jwtSecret)) {
    throw new Error('MOCK_JWT_SECRET must be a randomly generated 32-byte hex secret')
  }
  const adminPassword = env.MOCK_ADMIN_PASSWORD ?? ''
  const approverPassword = env.MOCK_APPROVER_PASSWORD ?? ''
  if ([adminPassword, approverPassword].some(password => password.length < 12 || password.length > 128)
      || adminPassword === approverPassword) {
    throw new Error('Set distinct local mock passwords of 12 to 128 characters')
  }
  return { host: HOST, port: 8081, origin: ORIGIN, jwtSecret, adminPassword, approverPassword }
}
