-- A repeated request returns the first record instead of adding another. Existing rows keep a null key.
ALTER TABLE "expenses" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "customer_receipts" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "stock_adjustments" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "stock_transfers" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "leave_requests" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "expenses_organizationId_idempotencyKey_key" ON "expenses"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "customer_receipts_organizationId_idempotencyKey_key" ON "customer_receipts"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "stock_adjustments_organizationId_idempotencyKey_key" ON "stock_adjustments"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "stock_transfers_organizationId_idempotencyKey_key" ON "stock_transfers"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "leave_requests_organizationId_idempotencyKey_key" ON "leave_requests"("organizationId", "idempotencyKey");
