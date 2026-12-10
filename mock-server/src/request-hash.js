import { createHash } from 'node:crypto'
import canonicalize from 'canonicalize'

export function requestHash({ requestId, agentId, action, resource, params }) {
  const canonical = canonicalize({ requestId, agentId, action, resource, params })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}
