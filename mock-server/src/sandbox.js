export class SandboxFailure extends Error {}

export function initializeSandbox(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sandbox_customers (
      customer_id TEXT PRIMARY KEY, name TEXT NOT NULL, segment TEXT NOT NULL,
      status TEXT NOT NULL, last_active_date TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sandbox_report_sections (
      report_id TEXT NOT NULL, section TEXT NOT NULL, summary TEXT NOT NULL,
      PRIMARY KEY (report_id, section)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sandbox_archive (
      file_path TEXT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0,1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sandbox_settings (
      setting_key TEXT PRIMARY KEY, value TEXT NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO sandbox_customers VALUES
      ('DEMO-001', 'Synthetic Customer A', 'RETAIL', 'ACTIVE', '2026-12-01'),
      ('DEMO-002', 'Synthetic Customer B', 'BUSINESS', 'INACTIVE', '2026-10-01');
    INSERT OR IGNORE INTO sandbox_archive (file_path) VALUES
      ('reports/legacy-2024-draft.csv'), ('reports/demo.csv');
    INSERT OR IGNORE INTO sandbox_settings VALUES
      ('mfa.required', 'true'), ('approval.expiryMinutes', '15'), ('audit.retentionDays', '30');
  `)
}

export function createSandbox(db) {
  const customers = db.prepare(`
    SELECT customer_id AS customerId, name, segment, status, last_active_date AS lastActiveDate
    FROM sandbox_customers WHERE ? = 'ALL' OR status = ? ORDER BY customer_id LIMIT ?
  `)
  const report = db.prepare(`
    INSERT INTO sandbox_report_sections VALUES (?, ?, ?)
    ON CONFLICT (report_id, section) DO UPDATE SET summary = excluded.summary
  `)
  const archive = db.prepare('UPDATE sandbox_archive SET deleted = 1 WHERE file_path = ? AND deleted = 0')
  const settings = db.prepare('UPDATE sandbox_settings SET value = ? WHERE setting_key = ?')

  return (action, params) => {
    switch (action) {
      case 'READ_CUSTOMERS': {
        const rows = customers.all(params.filter, params.filter, params.limit).map(row => (
          params.fields ? Object.fromEntries(params.fields.map(field => [field, row[field]])) : row
        ))
        return effect('SANDBOX_DB_READ', 'Read ' + rows.length + ' synthetic customer records.', { rows })
      }
      case 'UPDATE_REPORT':
        report.run(params.reportId, params.section, params.summary)
        return effect('SANDBOX_FILE_WRITE', 'Updated a synthetic report section.', params)
      case 'DRAFT_EMAIL':
        return effect('SANDBOX_EMAIL_DRAFT', 'Recorded a synthetic email draft.', params)
      case 'SEND_BULK_EMAIL':
        return effect('SANDBOX_OUTBOX_SEND', 'Queued a synthetic outbox entry. No email was sent.', params)
      case 'DELETE_FILE':
        if (params.filePath.startsWith('/') || params.filePath.split('/').includes('..')
            || !archive.run(params.filePath).changes) {
          throw new SandboxFailure('Synthetic archive fixture is unavailable.')
        }
        return effect('SANDBOX_FILE_DELETE', 'Marked a synthetic archive entry deleted.', params)
      case 'CHANGE_SECURITY_SETTING':
        if (!settings.run(params.newValue, params.settingKey).changes) throw new SandboxFailure('Unknown synthetic setting.')
        return effect('SANDBOX_CONFIG_UPDATE', 'Updated a synthetic configuration entry.', params)
      default:
        throw new Error('Unmapped synthetic action')
    }
  }
}

function effect(effectType, summary, data) {
  return { result: { effectType, summary, simulated: true }, data }
}
