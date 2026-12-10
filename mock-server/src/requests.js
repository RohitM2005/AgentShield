import { authenticateAgent } from './auth.js'
import { addContractRoute } from './contract-route.js'
import { badRequest } from './errors.js'

export function registerRequestRoutes(app, contract, auth, store, now = Date.now) {
  app.decorateRequest('agent', null)
  app.decorateRequest('reviewer', null)
  const add = (id, status, authorize, run) => addContractRoute(app, contract.get(id), status, authorize, run)
  const owner = async request => { request.agent = authenticateAgent(request.headers, store) }
  const admin = async request => { await auth.requireHuman(request.headers.authorization, ['ADMIN']) }
  const reviewer = async request => {
    request.reviewer = await auth.requireHuman(request.headers.authorization, ['ADMIN', 'APPROVER'])
  }

  add('submitActionRequest', 201, owner, request => {
    // Archive fixtures use relative sandbox paths. Filesystem checks belong to execution.
    const path = request.body.action === 'DELETE_FILE' && request.body.params.filePath
    if (path && (path.startsWith('/') || path.split('/').includes('..'))) throw badRequest()
    return store.submitRequest(request.agent.id, request.body, now())
  })
  add('getOwnRequestStatus', 200, owner, (request, { id }) => (
    store.getOwnedRequest(id.toLowerCase(), request.agent.id, now())
  ))
  add('executeApprovedRequest', 200, owner, request => {
    const claim = store.claimExecution(request.body.requestId.toLowerCase(), request.agent.id, now)
    return store.completeExecution(claim, now)
  })
  add('listRequests', 200, admin, (_request, filters) => store.listRequests(filters, now()))
  add('listPendingRequests', 200, reviewer, (_request, filters) => store.listPendingRequests(filters, now))
  add('decideApproval', 200, reviewer, (request, { requestId }) => (
    store.decideApproval(requestId.toLowerCase(), request.reviewer.id, request.body, now)
  ))
  add('listPolicies', 200, admin, () => store.listPolicies())
  add('listAuditEvents', 200, admin, (_request, filters) => store.listAuditEvents(filters))
  add('getDashboardStats', 200, admin, () => store.getDashboardStats(now))
}
