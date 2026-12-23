-- Additive only. Existing organisations keep NULL until they choose to apply their trade's setup.
-- 1. Which industry setup was applied, and which version of it: { key, version, appliedAt }.
ALTER TABLE "organizations" ADD COLUMN "industrySetup" JSONB;

-- 2. Faulty goods sent back to a supplier or service centre. A record of the claim only: stock and money move through
--    the existing purchase return and job card.
CREATE TYPE "SupplierClaimStatus" AS ENUM ('open', 'sent', 'approved', 'rejected', 'closed');
CREATE TYPE "SupplierClaimResult" AS ENUM ('repaired', 'replaced', 'credit', 'refused');
CREATE TABLE "supplier_claims" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
  "number" TEXT NOT NULL,
  "branchId" UUID NOT NULL,
  "supplierId" UUID NOT NULL,
  "productId" UUID NOT NULL,
  "supplierName" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "serialNo" TEXT,
  "jobId" UUID,
  "jobNumber" TEXT,
  "problem" TEXT NOT NULL,
  "status" "SupplierClaimStatus" NOT NULL DEFAULT 'open',
  "result" "SupplierClaimResult",
  "reference" TEXT,
  "replacementSerialNo" TEXT,
  "creditMinor" BIGINT,
  "expectedAt" TIMESTAMPTZ(3),
  "history" JSONB NOT NULL DEFAULT '[]',
  "idempotencyKey" TEXT,
  "createdBy" UUID,
  "createdByName" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "supplier_claims_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "supplier_claims_organizationId_id_key" ON "supplier_claims"("organizationId", "id");
CREATE UNIQUE INDEX "supplier_claims_organizationId_number_key" ON "supplier_claims"("organizationId", "number");
CREATE UNIQUE INDEX "supplier_claims_organizationId_idempotencyKey_key" ON "supplier_claims"("organizationId", "idempotencyKey");
CREATE INDEX "supplier_claims_organizationId_branchId_status_idx" ON "supplier_claims"("organizationId", "branchId", "status");
CREATE INDEX "supplier_claims_organizationId_serialNo_idx" ON "supplier_claims"("organizationId", "serialNo");
ALTER TABLE "supplier_claims" ADD CONSTRAINT "supplier_claims_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_claims" ADD CONSTRAINT "supplier_claims_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_claims" ADD CONSTRAINT "supplier_claims_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
