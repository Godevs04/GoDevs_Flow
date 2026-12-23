-- Additive only: existing movements and shifts keep their values, and nothing is recalculated.
-- 1. What a cash movement was for: the job, booking, bill or expense, and the customer.
ALTER TABLE "register_cash_movements"
  ADD COLUMN "source" TEXT,
  ADD COLUMN "refId" UUID,
  ADD COLUMN "refNumber" TEXT,
  ADD COLUMN "customerId" UUID,
  ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "register_cash_movements_organizationId_idempotencyKey_key" ON "register_cash_movements"("organizationId", "idempotencyKey");
CREATE INDEX "register_cash_movements_organizationId_refId_idx" ON "register_cash_movements"("organizationId", "refId");

-- 2. How the expected cash was made up, frozen when the shift is closed.
ALTER TABLE "register_shifts" ADD COLUMN "breakdown" JSONB;

-- 3. A recount after closing is added next to the first count, never over it.
CREATE TABLE "register_shift_corrections" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
  "shiftId" UUID NOT NULL,
  "previousCountedCashMinor" BIGINT NOT NULL,
  "countedCashMinor" BIGINT NOT NULL,
  "reason" TEXT NOT NULL,
  "by" UUID,
  "byName" TEXT,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "register_shift_corrections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "register_shift_corrections_organizationId_shiftId_idx" ON "register_shift_corrections"("organizationId", "shiftId");
ALTER TABLE "register_shift_corrections" ADD CONSTRAINT "register_shift_corrections_organizationId_shiftId_fkey"
  FOREIGN KEY ("organizationId", "shiftId") REFERENCES "register_shifts"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
