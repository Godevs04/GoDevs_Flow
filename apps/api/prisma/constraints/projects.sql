-- Projects & tasks, the project cost ledger and pack settings. Idempotent (drop, then add); see core.sql.

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_money_chk;
ALTER TABLE projects ADD CONSTRAINT projects_money_chk CHECK (
  "budgetMinor" >= 0 AND "budgetLabourMinor" >= 0 AND "budgetMaterialMinor" >= 0 AND "budgetSubcontractMinor" >= 0
  AND "budgetExpenseMinor" >= 0 AND "contractValueMinor" >= 0 AND "taskSeq" >= 0
);
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_dates_chk;
ALTER TABLE projects ADD CONSTRAINT projects_dates_chk CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
-- A manager is a whole person (kind, id and name) or none.
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_manager_chk;
ALTER TABLE projects ADD CONSTRAINT projects_manager_chk CHECK (("managerKind" IS NULL) = ("managerId" IS NULL));

ALTER TABLE milestones DROP CONSTRAINT IF EXISTS milestones_amount_chk;
ALTER TABLE milestones ADD CONSTRAINT milestones_amount_chk CHECK ("amountMinor" >= 0);
-- A billed milestone names its invoice; an unbilled one does not.
ALTER TABLE milestones DROP CONSTRAINT IF EXISTS milestones_billed_chk;
ALTER TABLE milestones ADD CONSTRAINT milestones_billed_chk CHECK ((status = 'billed') = ("invoiceId" IS NOT NULL));

ALTER TABLE project_tasks DROP CONSTRAINT IF EXISTS project_tasks_assignee_chk;
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_assignee_chk CHECK (("assigneeKind" IS NULL) = ("assigneeId" IS NULL));
ALTER TABLE project_tasks DROP CONSTRAINT IF EXISTS project_tasks_estimate_chk;
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_estimate_chk CHECK ("estimateHoursMilli" IS NULL OR "estimateHoursMilli" >= 0);

ALTER TABLE timesheets DROP CONSTRAINT IF EXISTS timesheets_hours_chk;
ALTER TABLE timesheets ADD CONSTRAINT timesheets_hours_chk CHECK ("hoursMilli" > 0 AND "hoursMilli" <= 24000 AND "costRateMinor" >= 0 AND "costMinor" >= 0);

-- A cost belongs to exactly one project or one crop cycle.
ALTER TABLE project_costs DROP CONSTRAINT IF EXISTS project_costs_owner_chk;
ALTER TABLE project_costs ADD CONSTRAINT project_costs_owner_chk CHECK (num_nonnulls("projectId", "cropCycleId") = 1);
ALTER TABLE project_costs DROP CONSTRAINT IF EXISTS project_costs_amount_chk;
ALTER TABLE project_costs ADD CONSTRAINT project_costs_amount_chk CHECK ("amountMinor" >= 0);

ALTER TABLE pack_settings DROP CONSTRAINT IF EXISTS pack_settings_ranges_chk;
ALTER TABLE pack_settings ADD CONSTRAINT pack_settings_ranges_chk CHECK (
  coalesce("tds194cIndividualRate", 0) BETWEEN 0 AND 10000 AND coalesce("tds194cOtherRate", 0) BETWEEN 0 AND 10000
  AND coalesce("tds194hRate", 0) BETWEEN 0 AND 10000 AND coalesce("lateInterestAnnualRate", 0) BETWEEN 0 AND 10000
  AND coalesce("tds194cSingleThresholdMinor", 0) >= 0 AND coalesce("tds194cAnnualThresholdMinor", 0) >= 0
  AND coalesce("tds194hAnnualThresholdMinor", 0) >= 0 AND coalesce("lateInterestGraceDays", 0) >= 0 AND coalesce("attendanceEditDays", 0) >= 0
);
