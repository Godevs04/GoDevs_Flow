-- GST on purchases as credit in states: waiting, claimed, given back, lost; and GSTR-2B as read from the portal's file.
-- Four new tables and four new types. No existing table, row, bill, journal or figure changes, and nothing is filled in for old purchases.
-- Way back: an older server ignores the tables. It reads every purchase, but counts waiting GST as credit again (docs/product/GST_CREDIT_STATES_SCOPE.md, section 8).

-- CreateEnum
CREATE TYPE "GstCreditStep" AS ENUM ('claim', 'unclaim', 'give_back', 'claim_again', 'lose', 'supplier_return', 'cancel');

-- CreateEnum
CREATE TYPE "GstDocumentKind" AS ENUM ('bill', 'credit_note', 'debit_note');

-- CreateEnum
CREATE TYPE "GstAvailability" AS ENUM ('yes', 'no', 'rejected', 'reversed');

-- CreateTable
CREATE TABLE "gst_credits" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "receiptId" UUID,
    "raBillId" UUID,
    "branchId" UUID NOT NULL,
    "gstin" TEXT NOT NULL,
    "billDate" DATE NOT NULL,
    "billCgstMinor" BIGINT NOT NULL DEFAULT 0,
    "billSgstMinor" BIGINT NOT NULL DEFAULT 0,
    "billIgstMinor" BIGINT NOT NULL DEFAULT 0,
    "billCessMinor" BIGINT NOT NULL DEFAULT 0,
    "waitingCgstMinor" BIGINT NOT NULL DEFAULT 0,
    "waitingSgstMinor" BIGINT NOT NULL DEFAULT 0,
    "waitingIgstMinor" BIGINT NOT NULL DEFAULT 0,
    "waitingCessMinor" BIGINT NOT NULL DEFAULT 0,
    "claimedCgstMinor" BIGINT NOT NULL DEFAULT 0,
    "claimedSgstMinor" BIGINT NOT NULL DEFAULT 0,
    "claimedIgstMinor" BIGINT NOT NULL DEFAULT 0,
    "claimedCessMinor" BIGINT NOT NULL DEFAULT 0,
    "givenBackCgstMinor" BIGINT NOT NULL DEFAULT 0,
    "givenBackSgstMinor" BIGINT NOT NULL DEFAULT 0,
    "givenBackIgstMinor" BIGINT NOT NULL DEFAULT 0,
    "givenBackCessMinor" BIGINT NOT NULL DEFAULT 0,
    "lostCgstMinor" BIGINT NOT NULL DEFAULT 0,
    "lostSgstMinor" BIGINT NOT NULL DEFAULT 0,
    "lostIgstMinor" BIGINT NOT NULL DEFAULT 0,
    "lostCessMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gst_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_credit_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "creditId" UUID NOT NULL,
    "step" "GstCreditStep" NOT NULL,
    "returnMonth" TEXT,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "documentId" UUID,
    "reason" TEXT,
    "followsId" UUID,
    "journalId" UUID,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gst_credit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_statements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "gstin" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "generatedOn" DATE NOT NULL,
    "files" TEXT[],
    "expectedCount" INTEGER,
    "readCount" INTEGER NOT NULL DEFAULT 0,
    "leftOut" JSONB,
    "replacedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gst_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_statement_documents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "statementId" UUID NOT NULL,
    "kind" "GstDocumentKind" NOT NULL,
    "supplierGstin" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "matchKey" TEXT,
    "replacesNumber" TEXT,
    "replacesDate" DATE,
    "totalMinor" BIGINT NOT NULL,
    "taxableMinor" BIGINT NOT NULL,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "reverseCharge" BOOLEAN NOT NULL DEFAULT false,
    "available" "GstAvailability" NOT NULL,
    "reason" TEXT,

    CONSTRAINT "gst_statement_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gst_credits_organizationId_gstin_billDate_idx" ON "gst_credits"("organizationId", "gstin", "billDate");

-- CreateIndex
CREATE INDEX "gst_credits_organizationId_branchId_idx" ON "gst_credits"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "gst_credits_organizationId_id_key" ON "gst_credits"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "gst_credits_organizationId_receiptId_key" ON "gst_credits"("organizationId", "receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "gst_credits_organizationId_raBillId_key" ON "gst_credits"("organizationId", "raBillId");

-- CreateIndex
CREATE INDEX "gst_credit_entries_organizationId_returnMonth_idx" ON "gst_credit_entries"("organizationId", "returnMonth");

-- CreateIndex
CREATE INDEX "gst_credit_entries_organizationId_documentId_idx" ON "gst_credit_entries"("organizationId", "documentId");

-- CreateIndex
CREATE INDEX "gst_credit_entries_organizationId_followsId_idx" ON "gst_credit_entries"("organizationId", "followsId");

-- CreateIndex
CREATE UNIQUE INDEX "gst_credit_entries_organizationId_id_key" ON "gst_credit_entries"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "gst_credit_entries_organizationId_creditId_idempotencyKey_key" ON "gst_credit_entries"("organizationId", "creditId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "gst_statements_organizationId_gstin_month_idx" ON "gst_statements"("organizationId", "gstin", "month");

-- CreateIndex
CREATE UNIQUE INDEX "gst_statements_organizationId_id_key" ON "gst_statements"("organizationId", "id");

-- CreateIndex
CREATE INDEX "gst_statement_documents_organizationId_statementId_idx" ON "gst_statement_documents"("organizationId", "statementId");

-- CreateIndex
CREATE INDEX "gst_statement_documents_organizationId_matchKey_idx" ON "gst_statement_documents"("organizationId", "matchKey");

-- CreateIndex
CREATE UNIQUE INDEX "gst_statement_documents_organizationId_id_key" ON "gst_statement_documents"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "gst_credits" ADD CONSTRAINT "gst_credits_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credits" ADD CONSTRAINT "gst_credits_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "purchase_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credits" ADD CONSTRAINT "gst_credits_organizationId_raBillId_fkey" FOREIGN KEY ("organizationId", "raBillId") REFERENCES "ra_bills"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credits" ADD CONSTRAINT "gst_credits_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credit_entries" ADD CONSTRAINT "gst_credit_entries_organizationId_creditId_fkey" FOREIGN KEY ("organizationId", "creditId") REFERENCES "gst_credits"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credit_entries" ADD CONSTRAINT "gst_credit_entries_organizationId_documentId_fkey" FOREIGN KEY ("organizationId", "documentId") REFERENCES "gst_statement_documents"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_credit_entries" ADD CONSTRAINT "gst_credit_entries_organizationId_followsId_fkey" FOREIGN KEY ("organizationId", "followsId") REFERENCES "gst_credit_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_statements" ADD CONSTRAINT "gst_statements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_statement_documents" ADD CONSTRAINT "gst_statement_documents_organizationId_statementId_fkey" FOREIGN KEY ("organizationId", "statementId") REFERENCES "gst_statements"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

