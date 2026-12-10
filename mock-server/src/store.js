import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { demoResources, demoUsers } from './fixtures.js'
import { hashPassword } from './auth.js'
import { HttpError } from './errors.js'
import { initializeRequests, requestStorage } from './request-store.js'
import { initializeExecution, executionStorage } from './execution-store.js'
import { auditStorage } from './reporting.js'

export function openStore(filename, config) {
  const db = new DatabaseSync(filename)
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA recursive_triggers = ON;
      PRAGMA busy_timeout = 5000;
      BEGIN;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL
          CHECK (role IN ('ADMIN', 'APPROVER')), password_hash TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED')),
        key_digest TEXT NOT NULL UNIQUE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS resources (
        id TEXT PRIMARY KEY, action TEXT NOT NULL UNIQUE, sensitivity TEXT NOT NULL,
        score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100), policy TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS agent_permissions (
        agent_id TEXT NOT NULL REFERENCES agents(id),
        resource_id TEXT NOT NULL REFERENCES resources(id),
        PRIMARY KEY (agent_id, resource_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS demo_agent (
        slot INTEGER PRIMARY KEY CHECK (slot = 1),
        agent_id TEXT NOT NULL REFERENCES agents(id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY, request_id TEXT, event_type TEXT NOT NULL,
        actor TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_events
        BEGIN SELECT RAISE(ABORT, 'Audit events are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_events
        BEGIN SELECT RAISE(ABORT, 'Audit events are append-only'); END;
    `)
    const findUser = db.prepare('SELECT id FROM users WHERE id = ?')
    const insertUser = db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)')
    for (const user of demoUsers) {
      if (!findUser.get(user.id)) {
        const password = user.role === 'ADMIN' ? config.adminPassword : config.approverPassword
        insertUser.run(user.id, user.email, user.role, hashPassword(password))
      }
    }
    const seedResource = db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
    for (const { action, resource, sensitivity, score, policy } of demoResources) {
      seedResource.run(resource, action, sensitivity, score, policy)
    }
    initializeRequests(db)
    initializeExecution(db)
    db.exec('COMMIT')
  } catch (error) {
    db.close()
    throw error
  }

  const publicFields = 'id, code AS agentCode, name, status'
  const byId = db.prepare('SELECT ' + publicFields + ' FROM agents WHERE id = ?')
  const insertAgent = db.prepare('INSERT INTO agents VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
  const updateStatus = db.prepare('UPDATE agents SET status = ? WHERE id = ?')
  const auditInsert = db.prepare('INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?)')
  const demoAssignment = db.prepare('SELECT agent_id FROM demo_agent WHERE slot = 1')
  const assignDemo = db.prepare('INSERT INTO demo_agent VALUES (1, ?)')
  const grant = db.prepare('INSERT INTO agent_permissions VALUES (?, ?) ON CONFLICT DO NOTHING')
  db.function('lower_search', { deterministic: true }, value => value.toLowerCase())
  const filters = ` FROM agents WHERE (? IS NULL OR status = ?)
    AND (instr(lower_search(name), ?) > 0 OR instr(lower_search(code), ?) > 0)`
  const count = db.prepare('SELECT COUNT(*) AS total' + filters)
  const list = db.prepare('SELECT ' + publicFields + filters + ' ORDER BY code LIMIT ? OFFSET ?')

  function transaction(run, mode = 'IMMEDIATE') {
    db.exec(mode === 'IMMEDIATE' ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = run()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function audit(type, actor, details, time, requestId = null) {
    auditInsert.run(randomUUID(), requestId, type, actor, JSON.stringify(details), time)
  }

  const requests = requestStorage(db, transaction, audit)
  return {
    ...requests,
    ...executionStorage(db, transaction, audit, requests),
    ...auditStorage(db, transaction),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT id, email, role FROM users WHERE id = ?'),
    agentByDigest: db.prepare('SELECT id, code, name, status FROM agents WHERE key_digest = ?'),
    insertAgent: db.prepare('INSERT INTO agents VALUES (?, ?, ?, ?, ?)'),
    registerAgent(agent, digest, actor, time) {
      transaction(() => {
        const { id, agentCode, name, status } = agent
        if (!insertAgent.run(id, agentCode, name, status, digest).changes) {
          throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'Agent registration conflict')
        }
        audit('AGENT_REGISTERED', actor, { agentId: id, status }, time)
      })
    },
    listAgents({ page, size, status = null, search = '' }) {
      const needle = search.toLowerCase()
      const parameters = [status, status, needle, needle]
      return transaction(() => {
        const { total } = count.get(...parameters)
        const offset = page * size
        const items = offset < total ? list.all(...parameters, size, offset) : []
        return { items, total }
      }, 'DEFERRED')
    },
    setAgentStatus(id, status, actor, time) {
      return transaction(() => {
        const agent = byId.get(id)
        if (!agent || agent.status === status) return agent
        updateStatus.run(status, id)
        audit('AGENT_STATUS_CHANGED', actor, { agentId: id, previousStatus: agent.status, status }, time)
        return { ...agent, status }
      })
    },
    provisionDemo(id, time) {
      return transaction(() => {
        if (byId.get(id)?.status !== 'ACTIVE') throw new Error('Select an existing ACTIVE agent UUID')
        const existing = demoAssignment.get()
        if (existing && existing.agent_id !== id) throw new Error('A different agent already owns the demo grants')
        if (!existing) assignDemo.run(id)
        let added = 0
        for (const { resource } of demoResources) added += grant.run(id, resource).changes
        if (added) audit('DEMO_AGENT_PROVISIONED', 'local-demo-provisioner', { agentId: id, grantsAdded: added }, time)
        return added
      })
    },
    close: () => db.close(),
  }
}
