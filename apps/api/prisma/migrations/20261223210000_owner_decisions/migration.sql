-- Additive only: every existing row keeps its values.
-- 1. Cash collected for old dues belongs to a drawer, and leaves it again when the receipt is cancelled.
ALTER TABLE "register_cash_movements" ADD COLUMN "receiptId" UUID;
CREATE UNIQUE INDEX "register_cash_movements_organizationId_receiptId_kind_key" ON "register_cash_movements"("organizationId", "receiptId", "kind");
ALTER TABLE "register_cash_movements" ADD CONSTRAINT "register_cash_movements_organizationId_receiptId_fkey"
  FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- 2. What a cancelled document had settled stays readable on the document itself.
ALTER TABLE "customer_receipts" ADD COLUMN "voidedAllocations" JSONB;
ALTER TABLE "supplier_payments" ADD COLUMN "voidedAllocations" JSONB;
ALTER TABLE "sales_invoices" ADD COLUMN "voidedAllocations" JSONB;

-- 3. Two-step sign-in and lockout for TeamGoDevs staff.
ALTER TABLE "platform_users"
  ADD COLUMN "mfaSecret" TEXT,
  ADD COLUMN "mfaEnabledAt" TIMESTAMPTZ(3),
  ADD COLUMN "mfaLastStep" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "mfaRecoveryHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lockedUntil" TIMESTAMPTZ(3);
