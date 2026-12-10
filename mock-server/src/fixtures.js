export const demoUsers = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'admin@agentshield.local', role: 'ADMIN' },
  { id: '11111111-1111-4111-8111-111111111112', email: 'approver@agentshield.local', role: 'APPROVER' },
]

export const demoResources = [
  { action: 'READ_CUSTOMERS', resource: 'customers-db', sensitivity: 'CONFIDENTIAL', score: 65, policy: 'ALLOW_WITH_LOG' },
  { action: 'UPDATE_REPORT', resource: 'quarterly-report', sensitivity: 'INTERNAL', score: 35, policy: 'ALLOW_WITH_LOG' },
  { action: 'DRAFT_EMAIL', resource: 'mail-drafts', sensitivity: 'INTERNAL', score: 5, policy: null },
  { action: 'SEND_BULK_EMAIL', resource: 'bulk-mailer', sensitivity: 'CONFIDENTIAL', score: 75, policy: 'REQUIRE_APPROVAL' },
  { action: 'DELETE_FILE', resource: 'archive-files', sensitivity: 'RESTRICTED', score: 90, policy: 'REQUIRE_APPROVAL' },
  { action: 'CHANGE_SECURITY_SETTING', resource: 'security-config', sensitivity: 'RESTRICTED', score: 95, policy: 'BLOCK' },
]
