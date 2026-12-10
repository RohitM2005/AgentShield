import { argon2Sync, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { forbidden, unauthorized } from './errors.js'

const ISSUER = 'agentshield-local-mock'
const AUDIENCE = 'agentshield-mock-dashboard'
const TOKEN_SECONDS = 900

function derivePassword(password, salt) {
  return argon2Sync('argon2id', {
    message: Buffer.from(password), nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
  })
}

export function hashPassword(password) {
  const salt = randomBytes(16)
  return salt.toString('hex') + ':' + derivePassword(password, salt).toString('hex')
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':').map(part => Buffer.from(part, 'hex'))
  return timingSafeEqual(derivePassword(password, salt), hash)
}

const digestKey = key => createHash('sha256').update(key).digest('hex')

export function newAgentCredential() {
  const key = randomBytes(32).toString('base64url')
  return { key, digest: digestKey(key) }
}

export function authenticateAgent(headers, store) {
  const key = headers['x-api-key']
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw unauthorized()
  const agent = store.agentByDigest.get(digestKey(key))
  if (!agent) throw unauthorized()
  return agent
}

export function createHumanAuth(store, jwtSecret, now = Date.now) {
  const secret = Buffer.from(jwtSecret, 'hex')
  const dummyHash = hashPassword(randomBytes(32).toString('hex'))
  return {
    async login(email, password) {
      const user = store.userByEmail.get(email)
      if (!verifyPassword(password, user?.password_hash ?? dummyHash) || !user) throw unauthorized()
      const issuedAt = Math.floor(now() / 1000)
      const expiry = issuedAt + TOKEN_SECONDS
      const token = await new SignJWT({ role: user.role })
        .setProtectedHeader({ alg: 'HS256' }).setSubject(user.id)
        .setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt(issuedAt).setExpirationTime(expiry).sign(secret)
      return { token, expiresAt: new Date(expiry * 1000).toISOString(), user: { id: user.id, email: user.email, role: user.role } }
    },
    async requireHuman(authorization, roles) {
      const token = typeof authorization === 'string' && /^Bearer ([^\s]+)$/i.exec(authorization)?.[1]
      if (!token) throw unauthorized()
      let payload
      try {
        ({ payload } = await jwtVerify(token, secret, {
          algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE,
          requiredClaims: ['sub', 'exp', 'iat', 'role'], currentDate: new Date(now()),
        }))
      } catch {
        throw unauthorized()
      }
      const user = store.userById.get(payload.sub)
      if (!user || user.role !== payload.role) throw unauthorized()
      if (!roles.includes(user.role)) throw forbidden()
      return user
    },
  }
}
