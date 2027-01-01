-- Rules for moving in (see prisma/schema/opening.prisma).

-- The same file once, unless the first one was undone.
CREATE UNIQUE INDEX IF NOT EXISTS migration_batches_saved_uq ON migration_batches ("organizationId", fingerprint) WHERE state = 'saved';
-- The same old bill once.
CREATE UNIQUE INDEX IF NOT EXISTS opening_bills_customer_uq ON opening_bills ("organizationId", "customerId", kind, "financialYear", "numberKey") WHERE "undoneAt" IS NULL AND "customerId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS opening_bills_supplier_uq ON opening_bills ("organizationId", "supplierId", kind, "financialYear", "numberKey") WHERE "undoneAt" IS NULL AND "supplierId" IS NOT NULL;

ALTER TABLE opening_bills DROP CONSTRAINT IF EXISTS opening_bills_party_chk;
ALTER TABLE opening_bills ADD CONSTRAINT opening_bills_party_chk CHECK (num_nonnulls("customerId", "supplierId") = 1);
ALTER TABLE opening_bills DROP CONSTRAINT IF EXISTS opening_bills_amount_chk;
ALTER TABLE opening_bills ADD CONSTRAINT opening_bills_amount_chk CHECK (
  "amountMinor" > 0 AND "paidMinor" >= 0 AND "balanceMinor" >= 0 AND "paidMinor" + "balanceMinor" = "amountMinor"
  AND coalesce("taxMinor", 0) >= 0 AND coalesce("taxRate", 0) BETWEEN 0 AND 10000
);
-- A bill whose file was undone has nothing settled on it.
ALTER TABLE opening_bills DROP CONSTRAINT IF EXISTS opening_bills_undone_chk;
ALTER TABLE opening_bills ADD CONSTRAINT opening_bills_undone_chk CHECK ("undoneAt" IS NULL OR "paidMinor" = 0);

ALTER TABLE opening_bill_settlements DROP CONSTRAINT IF EXISTS opening_bill_settlements_chk;
ALTER TABLE opening_bill_settlements ADD CONSTRAINT opening_bill_settlements_chk CHECK ("amountMinor" > 0 AND num_nonnulls("receiptId", "paymentId", "invoiceId") = 1);

ALTER TABLE migration_batches DROP CONSTRAINT IF EXISTS migration_batches_undone_chk;
ALTER TABLE migration_batches ADD CONSTRAINT migration_batches_undone_chk CHECK ((state = 'undone') = ("undoneAt" IS NOT NULL));
ALTER TABLE opening_setups DROP CONSTRAINT IF EXISTS opening_setups_chk;
ALTER TABLE opening_setups ADD CONSTRAINT opening_setups_chk CHECK (status = 'open' OR "finishedAt" IS NOT NULL);
