import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerAgentRoutes } from './agents.js'
import { createHumanAuth } from './auth.js'
import { loadContract } from './contract.js'
import { addContractRoute } from './contract-route.js'
import { badRequest, forbidden, HttpError } from './errors.js'
import { parseStrictJson } from './json.js'
import { registerRequestRoutes } from './requests.js'

export async function createApp(config, store, now) {
  const app = Fastify({ logger: false, exposeHeadRoutes: false, bodyLimit: 16 * 1024 })
  const contract = loadContract()
  const auth = createHumanAuth(store, config.jwtSecret, now)

  app.addHook('onRequest', async request => {
    const origin = request.headers.origin
    if (origin !== undefined && origin !== config.origin) throw forbidden()
  })
  await app.register(cors, {
    origin: config.origin,
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
    credentials: false,
  })
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
    try { done(null, parseStrictJson(body)) } catch (error) { done(error) }
  })
  app.setErrorHandler((error, _request, reply) => {
    const known = error instanceof HttpError ? error
      : error.statusCode >= 400 && error.statusCode < 500 ? badRequest()
        : new HttpError(500, 'INTERNAL_ERROR', 'Unexpected internal error')
    reply.code(known.statusCode).send({ code: known.code, message: known.message })
  })
  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({ code: 'NOT_FOUND', message: 'Resource not found' })
  })

  addContractRoute(app, contract.get('loginUser'), 200, undefined, async (request, _values, reply) => {
    const { email, password } = request.body
    const response = await auth.login(email, password)
    reply.header('Cache-Control', 'no-store')
    return response
  })
  registerAgentRoutes(app, contract, auth, store, now)
  registerRequestRoutes(app, contract, auth, store, now)
  return app
}
