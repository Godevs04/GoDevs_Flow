-- Corrections: receipts, supplier payments and goods receipts can be cancelled with a reason (their postings are reversed).
-- Supplier payments gain the same repeat protection as customer receipts. Additive only: existing rows keep nulls.
ALTER TABLE "customer_receipts" ADD COLUMN "voidedAt" TIMESTAMPTZ(3), ADD COLUMN "voidReason" TEXT, ADD COLUMN "voidedBy" UUID;
ALTER TABLE "purchase_receipts" ADD COLUMN "voidedAt" TIMESTAMPTZ(3), ADD COLUMN "voidReason" TEXT, ADD COLUMN "voidedBy" UUID;
ALTER TABLE "supplier_payments" ADD COLUMN "idempotencyKey" TEXT, ADD COLUMN "voidedAt" TIMESTAMPTZ(3), ADD COLUMN "voidReason" TEXT, ADD COLUMN "voidedBy" UUID;

CREATE UNIQUE INDEX "supplier_payments_organizationId_idempotencyKey_key" ON "supplier_payments"("organizationId", "idempotencyKey");
