-- Moving in from another program: start date, unpaid old bills and advances, and the record of each file.
-- Five new tables and their lists of values. No existing table, row, journal or figure changes.
-- Way back: an older server ignores these tables. It would then also ignore an open old bill when a payment comes in,
-- so after going back to an older server, payments of customers with old bills must wait.
-- CreateEnum
CREATE TYPE "OpeningStatus" AS ENUM ('open', 'finished');

-- CreateEnum
CREATE TYPE "MigrationKind" AS ENUM ('customers', 'suppliers', 'bill', 'accounts');

-- CreateEnum
CREATE TYPE "MigrationState" AS ENUM ('saved', 'undone');

-- CreateEnum
CREATE TYPE "MigrationRowResult" AS ENUM ('created', 'used', 'left_out');

-- CreateEnum
CREATE TYPE "OpeningBillKind" AS ENUM ('bill', 'advance');

-- CreateTable
CREATE TABLE "opening_setups" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "startDate" DATE NOT NULL,
    "status" "OpeningStatus" NOT NULL DEFAULT 'open',
    "oldTotals" JSONB,
    "profitBeforeMinor" BIGINT,
    "differenceReason" TEXT,
    "finishedAt" TIMESTAMPTZ(3),
    "finishedBy" UUID,
    "reopenedAt" TIMESTAMPTZ(3),
    "reopenedBy" UUID,
    "reopenReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "opening_setups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "migration_batches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "kind" "MigrationKind" NOT NULL,
    "state" "MigrationState" NOT NULL DEFAULT 'saved',
    "fingerprint" TEXT NOT NULL,
    "branchId" UUID,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "leftOutCount" INTEGER NOT NULL DEFAULT 0,
    "billsMinor" BIGINT NOT NULL DEFAULT 0,
    "advancesMinor" BIGINT NOT NULL DEFAULT 0,
    "accounts" JSONB,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMPTZ(3),
    "undoneBy" UUID,
    "undoReason" TEXT,

    CONSTRAINT "migration_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "migration_rows" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "batchId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "result" "MigrationRowResult" NOT NULL,
    "customerId" UUID,
    "supplierId" UUID,

    CONSTRAINT "migration_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opening_bills" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "batchId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "supplierId" UUID,
    "kind" "OpeningBillKind" NOT NULL DEFAULT 'bill',
    "number" TEXT NOT NULL,
    "numberKey" TEXT NOT NULL,
    "financialYear" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "dueDate" TIMESTAMPTZ(3),
    "amountMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "balanceMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT,
    "taxRate" INTEGER,
    "creditTaken" BOOLEAN,
    "undoneAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "opening_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opening_bill_settlements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "openingBillId" UUID NOT NULL,
    "receiptId" UUID,
    "paymentId" UUID,
    "invoiceId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opening_bill_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "opening_setups_organizationId_key" ON "opening_setups"("organizationId");

-- CreateIndex
CREATE INDEX "migration_batches_organizationId_createdAt_idx" ON "migration_batches"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "migration_batches_organizationId_id_key" ON "migration_batches"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "migration_batches_organizationId_idempotencyKey_key" ON "migration_batches"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "migration_rows_organizationId_customerId_idx" ON "migration_rows"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "migration_rows_organizationId_supplierId_idx" ON "migration_rows"("organizationId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "migration_rows_organizationId_batchId_lineNo_key" ON "migration_rows"("organizationId", "batchId", "lineNo");

-- CreateIndex
CREATE INDEX "opening_bills_organizationId_customerId_date_idx" ON "opening_bills"("organizationId", "customerId", "date");

-- CreateIndex
CREATE INDEX "opening_bills_organizationId_supplierId_date_idx" ON "opening_bills"("organizationId", "supplierId", "date");

-- CreateIndex
CREATE INDEX "opening_bills_organizationId_batchId_idx" ON "opening_bills"("organizationId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "opening_bills_organizationId_id_key" ON "opening_bills"("organizationId", "id");

-- CreateIndex
CREATE INDEX "opening_bill_settlements_organizationId_openingBillId_idx" ON "opening_bill_settlements"("organizationId", "openingBillId");

-- CreateIndex
CREATE INDEX "opening_bill_settlements_organizationId_receiptId_idx" ON "opening_bill_settlements"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "opening_bill_settlements_organizationId_paymentId_idx" ON "opening_bill_settlements"("organizationId", "paymentId");

-- CreateIndex
CREATE INDEX "opening_bill_settlements_organizationId_invoiceId_idx" ON "opening_bill_settlements"("organizationId", "invoiceId");

-- AddForeignKey
ALTER TABLE "opening_setups" ADD CONSTRAINT "opening_setups_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_batches" ADD CONSTRAINT "migration_batches_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_rows" ADD CONSTRAINT "migration_rows_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "migration_batches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_rows" ADD CONSTRAINT "migration_rows_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_rows" ADD CONSTRAINT "migration_rows_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bills" ADD CONSTRAINT "opening_bills_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "migration_batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bills" ADD CONSTRAINT "opening_bills_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bills" ADD CONSTRAINT "opening_bills_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bills" ADD CONSTRAINT "opening_bills_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bill_settlements" ADD CONSTRAINT "opening_bill_settlements_organizationId_openingBillId_fkey" FOREIGN KEY ("organizationId", "openingBillId") REFERENCES "opening_bills"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bill_settlements" ADD CONSTRAINT "opening_bill_settlements_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bill_settlements" ADD CONSTRAINT "opening_bill_settlements_organizationId_paymentId_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "supplier_payments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_bill_settlements" ADD CONSTRAINT "opening_bill_settlements_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

