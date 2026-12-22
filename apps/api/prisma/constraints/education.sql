-- Education pack: CHECK constraints and the partial unique index Prisma cannot express. Idempotent.

ALTER TABLE edu_courses DROP CONSTRAINT IF EXISTS edu_courses_fee_chk;
ALTER TABLE edu_courses ADD CONSTRAINT edu_courses_fee_chk CHECK (
  "feeMinor" > 0 AND "gstRate" BETWEEN 0 AND 10000 AND ("gstMode" = 'exempt' OR "gstRate" > 0)
  AND ("durationMonths" IS NULL OR "durationMonths" > 0)
);

ALTER TABLE edu_course_plans DROP CONSTRAINT IF EXISTS edu_course_plans_amount_chk;
ALTER TABLE edu_course_plans ADD CONSTRAINT edu_course_plans_amount_chk CHECK ("amountMinor" > 0 AND "dueAfterDays" >= 0);

-- Capacity: a seat is taken by a conditional increment; the database refuses an overfull batch regardless.
ALTER TABLE edu_batches DROP CONSTRAINT IF EXISTS edu_batches_capacity_chk;
ALTER TABLE edu_batches ADD CONSTRAINT edu_batches_capacity_chk CHECK ("capacity" > 0 AND "enrolledCount" >= 0 AND "enrolledCount" <= "capacity");

ALTER TABLE edu_enrolments DROP CONSTRAINT IF EXISTS edu_enrolments_money_chk;
ALTER TABLE edu_enrolments ADD CONSTRAINT edu_enrolments_money_chk CHECK (
  "feeMinor" >= 0 AND "concessionMinor" >= 0 AND "netFeeMinor" >= 0 AND "paidMinor" >= 0 AND "paidMinor" <= "netFeeMinor"
);

ALTER TABLE edu_instalments DROP CONSTRAINT IF EXISTS edu_instalments_money_chk;
ALTER TABLE edu_instalments ADD CONSTRAINT edu_instalments_money_chk CHECK ("amountMinor" >= 0 AND "paidMinor" >= 0 AND "paidMinor" <= "amountMinor");

ALTER TABLE edu_concessions DROP CONSTRAINT IF EXISTS edu_concessions_amount_chk;
ALTER TABLE edu_concessions ADD CONSTRAINT edu_concessions_amount_chk CHECK ("amountMinor" >= 0);

ALTER TABLE edu_fee_receipts DROP CONSTRAINT IF EXISTS edu_fee_receipts_amount_chk;
ALTER TABLE edu_fee_receipts ADD CONSTRAINT edu_fee_receipts_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE edu_fee_receipt_allocations DROP CONSTRAINT IF EXISTS edu_fee_receipt_allocations_amount_chk;
ALTER TABLE edu_fee_receipt_allocations ADD CONSTRAINT edu_fee_receipt_allocations_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE edu_refunds DROP CONSTRAINT IF EXISTS edu_refunds_amount_chk;
ALTER TABLE edu_refunds ADD CONSTRAINT edu_refunds_amount_chk CHECK ("amountMinor" > 0);

-- One active enrolment per student and batch, whatever happens concurrently.
CREATE UNIQUE INDEX IF NOT EXISTS edu_enrolments_active_student_batch_key
  ON edu_enrolments ("organizationId", "studentId", "batchId") WHERE status = 'active';
