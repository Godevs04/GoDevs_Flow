-- HRM and payroll: CHECK constraints and partial unique indexes Prisma cannot express. Idempotent (drop,
-- then add): applied after every migration with prisma/rls.sql by scripts/apply-rls.mjs.

-- ------------------------------------------------------------------ employees

ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_money_chk;
ALTER TABLE employees ADD CONSTRAINT employees_money_chk CHECK (
  "monthlyCtcMinor" >= 0 AND "tdsMonthlyMinor" >= 0 AND "commissionRate" BETWEEN 0 AND 10000
  AND ("noticePeriodDays" IS NULL OR "noticePeriodDays" BETWEEN 0 AND 365)
);
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_exit_chk;
ALTER TABLE employees ADD CONSTRAINT employees_exit_chk CHECK (status = 'active' OR "exitDate" IS NOT NULL);
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_weekly_off_chk;
ALTER TABLE employees ADD CONSTRAINT employees_weekly_off_chk CHECK ("weeklyOff" <@ ARRAY[0, 1, 2, 3, 4, 5, 6]);

-- A login belongs to at most one current (not exited) employee.
DROP INDEX IF EXISTS employees_user_live_key;
CREATE UNIQUE INDEX employees_user_live_key ON employees ("organizationId", "userId") WHERE "userId" IS NOT NULL AND status <> 'exited';

ALTER TABLE employee_leave_balances DROP CONSTRAINT IF EXISTS employee_leave_balances_chk;
ALTER TABLE employee_leave_balances ADD CONSTRAINT employee_leave_balances_chk CHECK ("balanceMilli" >= 0);

-- ------------------------------------------------------------------ attendance and leave

ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_times_chk;
ALTER TABLE attendance ADD CONSTRAINT attendance_times_chk CHECK (
  "overtimeMinutes" BETWEEN 0 AND 1440
  AND ("checkIn" IS NULL OR "checkIn" ~ '^\d{2}:\d{2}$') AND ("checkOut" IS NULL OR "checkOut" ~ '^\d{2}:\d{2}$')
);

ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_range_chk;
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_range_chk CHECK (
  "to" >= "from" AND "daysMilli" > 0 AND (NOT "halfDay" OR ("from" = "to" AND "daysMilli" = 500))
);

-- ------------------------------------------------------------------ payroll

ALTER TABLE payroll_settings DROP CONSTRAINT IF EXISTS payroll_settings_basis_chk;
ALTER TABLE payroll_settings ADD CONSTRAINT payroll_settings_basis_chk CHECK ("daysBasis" IN ('calendar', '30', '26') AND version >= 0);

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_period_chk;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_period_chk CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_money_chk;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_money_chk CHECK (
  "employeeCount" >= 0 AND "grossMinor" >= 0 AND "deductionsMinor" >= 0 AND "employerMinor" >= 0 AND "reimbursementMinor" >= 0
);
-- One live payroll run per month (a discarded draft is kept as cancelled).
DROP INDEX IF EXISTS payroll_runs_period_live_key;
CREATE UNIQUE INDEX payroll_runs_period_live_key ON payroll_runs ("organizationId", period) WHERE status <> 'cancelled';

ALTER TABLE payslips DROP CONSTRAINT IF EXISTS payslips_money_chk;
ALTER TABLE payslips ADD CONSTRAINT payslips_money_chk CHECK (
  "grossMinor" >= 0 AND "totalDeductionsMinor" >= 0 AND "reimbursementMinor" >= 0
  AND "netMinor" = "grossMinor" - "totalDeductionsMinor" + "reimbursementMinor"
  AND "paidDaysMilli" >= 0 AND "lopDaysMilli" >= 0 AND "daysInMonth" BETWEEN 1 AND 31
);
ALTER TABLE payslip_lines DROP CONSTRAINT IF EXISTS payslip_lines_amount_chk;
ALTER TABLE payslip_lines ADD CONSTRAINT payslip_lines_amount_chk CHECK ("amountMinor" >= 0);

ALTER TABLE salary_advances DROP CONSTRAINT IF EXISTS salary_advances_money_chk;
ALTER TABLE salary_advances ADD CONSTRAINT salary_advances_money_chk CHECK (
  "amountMinor" > 0 AND "monthlyRecoveryMinor" > 0 AND "monthlyRecoveryMinor" <= "amountMinor"
  AND "recoveredMinor" BETWEEN 0 AND "amountMinor"
);
-- One advance being recovered per employee at a time.
DROP INDEX IF EXISTS salary_advances_open_key;
CREATE UNIQUE INDEX salary_advances_open_key ON salary_advances ("organizationId", "employeeId") WHERE status = 'open';

-- ------------------------------------------------------------------ reimbursements

ALTER TABLE reimbursements DROP CONSTRAINT IF EXISTS reimbursements_money_chk;
ALTER TABLE reimbursements ADD CONSTRAINT reimbursements_money_chk CHECK (
  "amountMinor" > 0 AND "gstMinor" BETWEEN 0 AND "amountMinor"
  AND ("approvedMinor" IS NULL OR ("approvedMinor" > 0 AND "approvedMinor" <= "amountMinor"))
);
ALTER TABLE reimbursements DROP CONSTRAINT IF EXISTS reimbursements_state_chk;
ALTER TABLE reimbursements ADD CONSTRAINT reimbursements_state_chk CHECK (
  (status IN ('approved', 'paid') AND "approvedMinor" IS NOT NULL AND payout IS NOT NULL) OR status NOT IN ('approved', 'paid')
);
ALTER TABLE reimbursements DROP CONSTRAINT IF EXISTS reimbursements_paid_once_chk;
ALTER TABLE reimbursements ADD CONSTRAINT reimbursements_paid_once_chk CHECK (NOT ("payrollRunId" IS NOT NULL AND "exitId" IS NOT NULL));

-- ------------------------------------------------------------------ performance reviews

ALTER TABLE review_cycles DROP CONSTRAINT IF EXISTS review_cycles_period_chk;
ALTER TABLE review_cycles ADD CONSTRAINT review_cycles_period_chk CHECK ("periodTo" >= "periodFrom");

ALTER TABLE review_cycle_items DROP CONSTRAINT IF EXISTS review_cycle_items_weight_chk;
ALTER TABLE review_cycle_items ADD CONSTRAINT review_cycle_items_weight_chk CHECK (weight IS NULL OR weight BETWEEN 0 AND 100);

ALTER TABLE performance_reviews DROP CONSTRAINT IF EXISTS performance_reviews_ratings_chk;
ALTER TABLE performance_reviews ADD CONSTRAINT performance_reviews_ratings_chk CHECK (
  ("finalRating" IS NULL OR "finalRating" BETWEEN 1 AND 5)
  AND ("managerOverallRating" IS NULL OR "managerOverallRating" BETWEEN 1 AND 5)
  AND (status <> 'completed' OR "finalRating" IS NOT NULL)
);
ALTER TABLE performance_ratings DROP CONSTRAINT IF EXISTS performance_ratings_rating_chk;
ALTER TABLE performance_ratings ADD CONSTRAINT performance_ratings_rating_chk CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);

-- ------------------------------------------------------------------ exits

ALTER TABLE exit_settlements DROP CONSTRAINT IF EXISTS exit_settlements_dates_chk;
ALTER TABLE exit_settlements ADD CONSTRAINT exit_settlements_dates_chk CHECK ("lastWorkingDay" >= "noticeDate");
ALTER TABLE exit_settlements DROP CONSTRAINT IF EXISTS exit_settlements_money_chk;
ALTER TABLE exit_settlements ADD CONSTRAINT exit_settlements_money_chk CHECK (
  ("netMinor" IS NULL OR "netMinor" >= 0) AND ("grossMinor" IS NULL OR "grossMinor" >= 0)
  AND ("totalDeductionsMinor" IS NULL OR "totalDeductionsMinor" >= 0)
  AND (status NOT IN ('computed', 'approved', 'paid') OR "netMinor" IS NOT NULL)
);
-- One live exit per employee (a withdrawn resignation is kept as cancelled).
DROP INDEX IF EXISTS exit_settlements_employee_live_key;
CREATE UNIQUE INDEX exit_settlements_employee_live_key ON exit_settlements ("organizationId", "employeeId") WHERE status <> 'cancelled';

ALTER TABLE exit_settlement_lines DROP CONSTRAINT IF EXISTS exit_settlement_lines_amount_chk;
ALTER TABLE exit_settlement_lines ADD CONSTRAINT exit_settlement_lines_amount_chk CHECK ("amountMinor" >= 0);
ALTER TABLE exit_salary_periods DROP CONSTRAINT IF EXISTS exit_salary_periods_chk;
ALTER TABLE exit_salary_periods ADD CONSTRAINT exit_salary_periods_chk CHECK ("to" >= "from" AND "grossMinor" >= 0 AND "paidDaysMilli" >= 0);
