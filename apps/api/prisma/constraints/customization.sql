-- Customisation: forms, workflow tasks and notifications. Idempotent (drop, then add).

ALTER TABLE custom_configs DROP CONSTRAINT IF EXISTS custom_configs_version_chk;
ALTER TABLE custom_configs ADD CONSTRAINT custom_configs_version_chk CHECK (version >= 1);
ALTER TABLE custom_config_versions DROP CONSTRAINT IF EXISTS custom_config_versions_version_chk;
ALTER TABLE custom_config_versions ADD CONSTRAINT custom_config_versions_version_chk CHECK (version >= 1 AND ("fromVersion" IS NULL OR "fromVersion" >= 1));

ALTER TABLE user_dashboards DROP CONSTRAINT IF EXISTS user_dashboards_version_chk;
ALTER TABLE user_dashboards ADD CONSTRAINT user_dashboards_version_chk CHECK (version >= 1);

ALTER TABLE form_submissions DROP CONSTRAINT IF EXISTS form_submissions_version_chk;
ALTER TABLE form_submissions ADD CONSTRAINT form_submissions_version_chk CHECK ("formVersion" >= 1);

-- Approvals are approved/rejected/superseded; tasks are done. A decided item records when.
ALTER TABLE workflow_tasks DROP CONSTRAINT IF EXISTS workflow_tasks_status_chk;
ALTER TABLE workflow_tasks ADD CONSTRAINT workflow_tasks_status_chk CHECK (
  (kind = 'approval' AND status IN ('pending', 'approved', 'rejected', 'superseded'))
  OR (kind = 'task' AND status IN ('pending', 'done'))
);
ALTER TABLE workflow_tasks DROP CONSTRAINT IF EXISTS workflow_tasks_decided_chk;
ALTER TABLE workflow_tasks ADD CONSTRAINT workflow_tasks_decided_chk CHECK (status = 'pending' OR "decidedAt" IS NOT NULL);
-- An escalation names its target completely, waits a positive number of hours, and only escalates once due.
ALTER TABLE workflow_tasks DROP CONSTRAINT IF EXISTS workflow_tasks_escalation_chk;
ALTER TABLE workflow_tasks ADD CONSTRAINT workflow_tasks_escalation_chk CHECK (
  ("escalationToKind" IS NULL) = ("escalationToId" IS NULL)
  AND ("escalationAfterHours" IS NULL OR "escalationAfterHours" > 0)
  AND ("escalateAt" IS NULL OR "escalationToId" IS NOT NULL)
  AND ("escalatedAt" IS NULL OR "escalateAt" IS NOT NULL)
);

ALTER TABLE notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_state_chk;
ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_state_chk CHECK (
  attempts >= 0 AND ((channel = 'in_app') = (status = 'delivered'))
);
