const detailKeys = {
  AGENT_REGISTERED: ['agentId', 'status'],
  AGENT_STATUS_CHANGED: ['agentId', 'previousStatus', 'status'],
  DEMO_AGENT_PROVISIONED: ['agentId', 'grantsAdded'],
  REQUEST_DECIDED: ['action', 'resource', 'decision', 'status', 'riskScore'],
  REQUEST_EXPIRED: ['status'],
  APPROVAL_GRANTED: ['decision', 'status'],
  APPROVAL_REJECTED: ['decision', 'status'],
  EXECUTION_CLAIMED: ['executionId', 'status'],
  REQUEST_EXECUTED: ['executionId', 'status', 'effectType'],
  EXECUTION_FAILED: ['executionId', 'status', 'code'],
}

export function auditStorage(db, transaction) {
  const filter = ` FROM audit_events WHERE (? IS NULL OR request_id = ?) AND (? IS NULL OR event_type = ?)
    AND (instr(lower_search(id), ?) > 0 OR instr(lower_search(coalesce(request_id, '')), ?) > 0
      OR instr(lower_search(event_type), ?) > 0 OR instr(lower_search(actor), ?) > 0)`
  const count = db.prepare('SELECT COUNT(*) AS total' + filter)
  const rows = db.prepare('SELECT *' + filter + ' ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?')

  return {
    listAuditEvents({ requestId = null, eventType = null, search = '', page, size }) {
      return transaction(() => {
        const id = requestId?.toLowerCase() ?? null
        const needle = search.toLowerCase()
        const args = [id, id, eventType, eventType, needle, needle, needle, needle]
        const { total } = count.get(...args)
        const offset = page * size
        const items = offset < total ? rows.all(...args, size, offset).map(auditView) : []
        return { items, total }
      }, 'DEFERRED')
    },
  }
}

function auditView(row) {
  const stored = JSON.parse(row.details)
  const keys = Object.hasOwn(detailKeys, row.event_type) ? detailKeys[row.event_type] : []
  const details = Object.fromEntries(keys.filter(key => Object.hasOwn(stored, key)).map(key => [key, stored[key]]))
  return { id: row.id, requestId: row.request_id, eventType: row.event_type, actor: row.actor,
    details, createdAt: row.created_at }
}
