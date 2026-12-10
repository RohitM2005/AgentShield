import { randomUUID } from 'node:crypto'
import { forbidden, HttpError } from './errors.js'
import { requestHash } from './request-hash.js'
import { createSandbox, initializeSandbox, SandboxFailure } from './sandbox.js'

export function initializeExecution(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS executions (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE REFERENCES requests(id),
      request_hash TEXT NOT NULL, claimed_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('EXECUTING','EXECUTED','FAILED')),
      executed_at TEXT, outcome TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sandbox_effects (
      request_id TEXT PRIMARY KEY REFERENCES executions(request_id),
      effect_type TEXT NOT NULL, data TEXT NOT NULL
    ) STRICT;
  `)
  initializeSandbox(db)
}

export function executionStorage(db, transaction, audit, { currentVerdict, expireRequest }) {
  const byId = db.prepare('SELECT * FROM requests WHERE id = ?')
  const agentById = db.prepare('SELECT id, status FROM agents WHERE id = ?')
  const approvalByRequest = db.prepare('SELECT * FROM approvals WHERE request_id = ?')
  const claimRequest = db.prepare(`
    UPDATE requests SET status = 'EXECUTING'
    WHERE id = ? AND agent_id = ? AND request_hash = ?
      AND ((status = 'ALLOWED' AND decision = 'ALLOW' AND expires_at IS NULL)
        OR (status = 'APPROVED' AND decision = 'HUMAN_APPROVAL' AND expires_at > ?))
  `)
  const insertClaim = db.prepare("INSERT INTO executions VALUES (?, ?, ?, ?, 'EXECUTING', NULL, NULL)")
  const claimById = db.prepare("SELECT * FROM executions WHERE id = ? AND request_id = ? AND status = 'EXECUTING'")
  const finishRequest = db.prepare("UPDATE requests SET status = ? WHERE id = ? AND status = 'EXECUTING'")
  const finishClaim = db.prepare("UPDATE executions SET status = ?, executed_at = ?, outcome = ? WHERE id = ? AND status = 'EXECUTING'")
  const insertEffect = db.prepare('INSERT INTO sandbox_effects VALUES (?, ?, ?)')
  const runSandbox = createSandbox(db)

  function loadClaim({ executionId, requestId }) {
    const claim = claimById.get(executionId, requestId)
    const row = byId.get(requestId)
    if (!claim || row?.status !== 'EXECUTING' || row.request_hash !== claim.request_hash) {
      throw new Error('Execution claim is unavailable')
    }
    return row
  }

  function finish(row, { executionId, requestId }, status, outcome, time) {
    if (!finishRequest.run(status, requestId).changes
        || !finishClaim.run(status, time, JSON.stringify(outcome), executionId).changes) {
      throw new Error('Execution claim could not be finalized')
    }
    const details = { executionId, status }
    if (outcome.result) details.effectType = outcome.result.effectType
    else details.code = outcome.error.code
    audit(status === 'EXECUTED' ? 'REQUEST_EXECUTED' : 'EXECUTION_FAILED', row.agent_id, details, time, requestId)
    return { executionId, requestId, status, executedAt: time, ...outcome }
  }

  return {
    claimExecution(id, agentId, now) {
      const claim = transaction(() => {
        const row = byId.get(id)
        if (!row) throw new HttpError(404, 'NOT_FOUND', 'Request not found')
        const agent = agentById.get(agentId)
        if (row.agent_id !== agentId || agent?.status !== 'ACTIVE') throw forbidden()

        const time = new Date(now()).toISOString()
        // Persist expiry separately from the HTTP 410.
        if (expireRequest(id, time) || row.status === 'EXPIRED') return null
        if (!['ALLOWED', 'APPROVED'].includes(row.status)) throw executionConflict()

        const hash = verifyHash(row)
        const verdict = currentVerdict(agent, row.resource, row.action)
        if (verdict.decision === 'BLOCK' || row.action === 'CHANGE_SECURITY_SETTING') throw forbidden()
        if (row.status === 'APPROVED') {
          const approval = approvalByRequest.get(id)
          if (approval?.decision !== 'APPROVE' || approval.request_hash !== hash
              || approval.expires_at !== row.expires_at || approval.decided_at >= approval.expires_at) {
            throw new Error('Execution approval binding is invalid')
          }
        } else if (verdict.decision === 'HUMAN_APPROVAL') {
          throw executionConflict()
        }

        if (!claimRequest.run(id, agentId, hash, time).changes) throw executionConflict()
        const executionId = randomUUID()
        insertClaim.run(executionId, id, hash, time)
        audit('EXECUTION_CLAIMED', agentId, { executionId, status: 'EXECUTING' }, time, id)
        return { executionId, requestId: id }
      })
      if (!claim) throw new HttpError(410, 'APPROVAL_EXPIRED', 'Approval deadline has passed')
      return claim
    },
    completeExecution(claim, now) {
      try {
        return transaction(() => {
          const row = loadClaim(claim)
          verifyHash(row)
          const { result, data } = runSandbox(row.action, JSON.parse(row.params))
          insertEffect.run(row.id, result.effectType, JSON.stringify(data))
          return finish(row, claim, 'EXECUTED', { result }, new Date(now()).toISOString())
        })
      } catch (error) {
        if (!(error instanceof SandboxFailure)) throw error
        return transaction(() => {
          const row = loadClaim(claim)
          const outcome = { error: { code: 'SANDBOX_TOOL_ERROR', message: error.message, retryable: false } }
          return finish(row, claim, 'FAILED', outcome, new Date(now()).toISOString())
        })
      }
    },
  }
}

function verifyHash(row) {
  const hash = requestHash({ requestId: row.id, agentId: row.agent_id, action: row.action,
    resource: row.resource, params: JSON.parse(row.params) })
  if (row.request_hash !== hash) throw new Error('Stored execution request integrity check failed')
  return hash
}

function executionConflict() {
  return new HttpError(409, 'INVALID_STATE_TRANSITION', 'Request is not eligible for execution')
}
