import { randomUUID } from 'node:crypto'
import { newAgentCredential } from './auth.js'
import { addContractRoute } from './contract-route.js'
import { HttpError } from './errors.js'

export function registerAgentRoutes(app, contract, auth, store, now = Date.now) {
  app.decorateRequest('admin', null)
  const add = (id, status, run) => addContractRoute(app, contract.get(id), status, async request => {
    request.admin = await auth.requireHuman(request.headers.authorization, ['ADMIN'])
  }, run)

  add('registerAgent', 201, (request, _values, reply) => {
    const id = randomUUID()
    const agent = { id, agentCode: 'AGENT-' + id, name: request.body.name, status: 'ACTIVE' }
    const { key, digest } = newAgentCredential()
    store.registerAgent(agent, digest, request.admin.id, new Date(now()).toISOString())
    reply.header('Cache-Control', 'no-store')
    return { ...agent, apiKey: key }
  })
  add('listAgents', 200, (_request, query) => store.listAgents(query))
  add('updateAgentStatus', 200, (request, values) => {
    const agent = store.setAgentStatus(
      values.id.toLowerCase(), request.body.status, request.admin.id, new Date(now()).toISOString(),
    )
    if (!agent) throw new HttpError(404, 'NOT_FOUND', 'Agent not found')
    return agent
  })
}
