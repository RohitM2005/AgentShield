\set ON_ERROR_STOP on

BEGIN;

SELECT set_config('agentshield.demo_agent_id', :'agent_id', true);

DO $provision_demo_agent$
DECLARE
    target_agent_id UUID := current_setting('agentshield.demo_agent_id')::UUID;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM agents WHERE id = target_agent_id AND status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'The supplied UUID must belong to an existing ACTIVE agent';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM agent_permissions
        WHERE agent_id = target_agent_id
          AND NOT (
              (action = 'READ_CUSTOMERS' AND resource_id = 'customers-db') OR
              (action = 'UPDATE_REPORT' AND resource_id = 'quarterly-report') OR
              (action = 'DRAFT_EMAIL' AND resource_id = 'mail-drafts') OR
              (action = 'SEND_BULK_EMAIL' AND resource_id = 'bulk-mailer') OR
              (action = 'DELETE_FILE' AND resource_id = 'archive-files') OR
              (action = 'CHANGE_SECURITY_SETTING' AND resource_id = 'security-config')
          )
    ) THEN
        RAISE EXCEPTION 'Agent has permissions outside the demo fixture; review them before provisioning';
    END IF;
END
$provision_demo_agent$;

WITH expected(action, resource_id) AS (
    VALUES
        ('READ_CUSTOMERS', 'customers-db'),
        ('UPDATE_REPORT', 'quarterly-report'),
        ('DRAFT_EMAIL', 'mail-drafts'),
        ('SEND_BULK_EMAIL', 'bulk-mailer'),
        ('DELETE_FILE', 'archive-files'),
        ('CHANGE_SECURITY_SETTING', 'security-config')
)
INSERT INTO agent_permissions (agent_id, action, resource_id)
SELECT current_setting('agentshield.demo_agent_id')::UUID, action, resource_id
FROM expected
ON CONFLICT (agent_id, action, resource_id) DO NOTHING
RETURNING action, resource_id;

COMMIT;
