import { randomUUID } from 'node:crypto'
import { badRequest, forbidden, HttpError, unauthorized } from './errors.js'
import { demoResources } from './fixtures.js'
import { evaluateProposal, redactParams } from './governance.js'
import { requestHash } from './request-hash.js'

const APPROVAL_WINDOW_MS = 15 * 60 * 1000

export function initializeRequests(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS policies (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, action_type TEXT NOT NULL REFERENCES resources(action),
      min_sensitivity TEXT NOT NULL CHECK (min_sensitivity IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
      effect TEXT NOT NULL CHECK (effect IN ('BLOCK','REQUIRE_APPROVAL','ALLOW_WITH_LOG')),
      enabled INTEGER NOT NULL CHECK (enabled IN (0,1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id),
      action TEXT NOT NULL, resource TEXT NOT NULL REFERENCES resources(id),
      params TEXT NOT NULL, reason TEXT NOT NULL, request_hash TEXT NOT NULL,
      decision TEXT NOT NULL, status TEXT NOT NULL, risk_score INTEGER,
      risk_factors TEXT NOT NULL, explanation TEXT NOT NULL,
      created_at TEXT NOT NULL, expires_at TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS requests_status_deadline ON requests(status, expires_at);
    CREATE TABLE IF NOT EXISTS approvals (
      request_id TEXT PRIMARY KEY REFERENCES requests(id),
      request_hash TEXT NOT NULL,
      reviewer_id TEXT NOT NULL REFERENCES users(id),
      decision TEXT NOT NULL CHECK (decision IN ('APPROVE','REJECT')),
      comment TEXT NOT NULL,
      decided_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS approval_no_update BEFORE UPDATE ON approvals
      BEGIN SELECT RAISE(ABORT, 'Approval decisions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS approval_no_delete BEFORE DELETE ON approvals
      BEGIN SELECT RAISE(ABORT, 'Approval decisions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS request_immutable BEFORE UPDATE OF
      id, agent_id, action, resource, params, reason, request_hash, decision, risk_score,
      risk_factors, explanation, created_at, expires_at ON requests
      BEGIN SELECT RAISE(ABORT, 'Original requests are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS request_no_delete BEFORE DELETE ON requests
      BEGIN SELECT RAISE(ABORT, 'Original requests are immutable'); END;
  `)
  const seed = db.prepare('INSERT INTO policies VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(id) DO NOTHING')
  for (const [index, row] of demoResources.entries()) {
    if (!row.policy) continue
    const id = '44444444-4444-4444-8444-' + String(index + 1).padStart(12, '0')
    seed.run(id, row.action + ' ' + row.policy, row.action, row.sensitivity, row.policy)
  }
}

export function requestStorage(db, transaction, audit) {
  const selectAgent = db.prepare('SELECT id, status FROM agents WHERE id = ?')
  const selectResource = db.prepare('SELECT * FROM resources WHERE id = ? AND action = ?')
  const permission = db.prepare('SELECT 1 FROM agent_permissions WHERE agent_id = ? AND resource_id = ?')
  const selectPolicies = db.prepare('SELECT * FROM policies WHERE action_type = ?')
  const allPolicies = db.prepare('SELECT * FROM policies ORDER BY id')
  const insert = db.prepare('INSERT INTO requests VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const joined = ' FROM requests r JOIN agents a ON a.id = r.agent_id'
  const projection = 'SELECT r.*, a.code AS agent_code'
  const byId = db.prepare(projection + joined + ' WHERE r.id = ?')
  const expireOne = db.prepare(`
    UPDATE requests SET status = 'EXPIRED'
    WHERE status IN ('PENDING', 'APPROVED') AND expires_at <= ? AND id = ?
    RETURNING id
  `)
  const expireDue = db.prepare(`
    UPDATE requests SET status = 'EXPIRED'
    WHERE status IN ('PENDING', 'APPROVED') AND expires_at <= ?
    RETURNING id
  `)
  const filters = joined + ` WHERE (? IS NULL OR r.status = ?) AND (? IS NULL OR r.decision = ?)
    AND (instr(lower_search(r.id), ?) > 0 OR instr(lower_search(a.code), ?) > 0
      OR instr(lower_search(r.action), ?) > 0 OR instr(lower_search(r.resource), ?) > 0)`
  const count = db.prepare('SELECT COUNT(*) AS total' + filters)
  const pageQuery = db.prepare(projection + filters + ' ORDER BY r.created_at DESC, r.id LIMIT ? OFFSET ?')
  const applyDecision = db.prepare(`
    UPDATE requests SET status = ?
    WHERE id = ? AND decision = 'HUMAN_APPROVAL' AND status = 'PENDING'
      AND expires_at > ? AND request_hash = ?
  `)
  const insertApproval = db.prepare(`
    INSERT INTO approvals (request_id, request_hash, reviewer_id, decision, comment, decided_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  const metrics = db.prepare(`
    SELECT COUNT(*) AS totalRequests,
      COUNT(*) FILTER (WHERE decision = 'ALLOW') AS allowed,
      COUNT(*) FILTER (WHERE decision = 'BLOCK') AS blocked,
      COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
      COUNT(*) FILTER (WHERE status = 'EXECUTED') AS executed,
      COUNT(*) FILTER (WHERE risk_score BETWEEN 0 AND 29) AS low,
      COUNT(*) FILTER (WHERE risk_score BETWEEN 30 AND 69) AS medium,
      COUNT(*) FILTER (WHERE risk_score BETWEEN 70 AND 100) AS high
    FROM requests
  `)

  function recordExpiry(rows, time) {
    for (const { id } of rows) audit('REQUEST_EXPIRED', 'mock-server', { status: 'EXPIRED' }, time, id)
  }

  function expireRequest(id, time) {
    const expired = expireOne.all(time, id)
    recordExpiry(expired, time)
    return expired.length > 0
  }

  function currentVerdict(agent, resource, action) {
    const rule = selectResource.get(resource, action)
    if (!rule) throw badRequest()
    return evaluateProposal(agent, rule, !!permission.get(agent.id, resource), selectPolicies.all(action).map(policyView))
  }

  function listPage({ status = null, decision = null, search = '', page, size }, time) {
    recordExpiry(expireDue.all(time), time)
    const needle = search.toLowerCase()
    const args = [status, status, decision, decision, needle, needle, needle, needle]
    const { total } = count.get(...args)
    const offset = page * size
    const items = offset < total ? pageQuery.all(...args, size, offset).map(requestView) : []
    return { items, total }
  }

  return {
    currentVerdict,
    expireRequest,
    submitRequest(agentId, { action, resource, params, reason }, now) {
      return transaction(() => {
        const agent = selectAgent.get(agentId)
        if (!agent) throw unauthorized()
        const verdict = currentVerdict(agent, resource, action)
        const id = randomUUID()
        const hash = requestHash({ requestId: id, agentId, action, resource, params })
        const createdAt = new Date(now).toISOString()
        const expiresAt = verdict.status === 'PENDING' ? new Date(now + APPROVAL_WINDOW_MS).toISOString() : null
        insert.run(id, agentId, action, resource, JSON.stringify(params), reason, hash, verdict.decision,
          verdict.status, verdict.riskScore, JSON.stringify(verdict.riskFactors), verdict.explanation, createdAt, expiresAt)
        audit('REQUEST_DECIDED', agentId, { action, resource, decision: verdict.decision, status: verdict.status,
          riskScore: verdict.riskScore }, createdAt, id)
        return requestView(byId.get(id))
      })
    },
    getOwnedRequest(id, agentId, now) {
      return transaction(() => {
        const row = byId.get(id)
        if (!row) throw new HttpError(404, 'NOT_FOUND', 'Request not found')
        if (row.agent_id !== agentId) throw forbidden()
        const time = new Date(now).toISOString()
        return requestView(expireRequest(id, time) ? { ...row, status: 'EXPIRED' } : row)
      })
    },
    listRequests(filters, now) {
      return transaction(() => listPage(filters, new Date(now).toISOString()))
    },
    listPendingRequests(filters, now) {
      return transaction(() => listPage({ ...filters, status: 'PENDING', decision: 'HUMAN_APPROVAL' },
        new Date(now()).toISOString()))
    },
    decideApproval(id, reviewerId, { decision, comment }, now) {
      const updated = transaction(() => {
        const row = byId.get(id)
        if (!row) throw new HttpError(404, 'NOT_FOUND', 'Request not found')
        const time = new Date(now()).toISOString()
        // Commit expiry and its audit event before the HTTP layer reports 410.
        if (expireRequest(id, time) || row.status === 'EXPIRED') return null
        if (row.decision !== 'HUMAN_APPROVAL' || row.status !== 'PENDING') throw approvalConflict()

        const hash = requestHash({
          requestId: row.id, agentId: row.agent_id, action: row.action,
          resource: row.resource, params: JSON.parse(row.params),
        })
        if (hash !== row.request_hash) throw new Error('Stored request integrity check failed')
        const status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED'
        if (!applyDecision.run(status, id, time, hash).changes) throw approvalConflict()
        insertApproval.run(id, hash, reviewerId, decision, comment, time, row.expires_at)
        audit(status === 'APPROVED' ? 'APPROVAL_GRANTED' : 'APPROVAL_REJECTED', reviewerId,
          { decision, status }, time, id)
        return requestView({ ...row, status })
      })
      if (!updated) throw new HttpError(410, 'APPROVAL_EXPIRED', 'Approval deadline has passed')
      return updated
    },
    listPolicies() {
      const items = allPolicies.all().map(policyView)
      return { items, total: items.length }
    },
    getDashboardStats(now) {
      return transaction(() => {
        const time = new Date(now()).toISOString()
        recordExpiry(expireDue.all(time), time)
        const { low, medium, high, ...counts } = metrics.get()
        return { ...counts, riskDistribution: { low, medium, high } }
      })
    },
  }
}

function approvalConflict() {
  return new HttpError(409, 'INVALID_STATE_TRANSITION', 'Request is not pending human approval')
}

function policyView(row) {
  return { id: row.id, name: row.name, actionType: row.action_type, minSensitivity: row.min_sensitivity,
    effect: row.effect, enabled: Boolean(row.enabled) }
}

function requestView(row) {
  return {
    id: row.id, agentId: row.agent_id, agentCode: row.agent_code, action: row.action, resource: row.resource,
    params: redactParams(row.action, JSON.parse(row.params)), reason: '[redacted]',
    decision: row.decision, status: row.status, riskScore: row.risk_score,
    riskFactors: JSON.parse(row.risk_factors), explanation: row.explanation,
    createdAt: row.created_at, expiresAt: row.expires_at,
  }
}
