-- GST rules with dates, the history of each GSTIN, and the GSTIN of the seller on the bill.
-- Two new tables and one new optional column on sales_invoices, which stays empty on every existing bill. No existing row, bill,
-- journal or figure changes. The server fills gst_rules at its start with exactly what the program used until now.
-- Way back: an older server ignores all of it, and prints today's GSTIN on every bill, as before.

-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN     "sellerGstin" TEXT;

-- CreateTable
CREATE TABLE "gst_rules" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "value" JSONB NOT NULL,
    "instrument" TEXT,
    "note" TEXT,
    "proposedBy" TEXT NOT NULL,
    "approvedAt" TIMESTAMPTZ(3),
    "approvedBy" TEXT,
    "withdrawnAt" TIMESTAMPTZ(3),
    "withdrawnBy" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gst_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_registrations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID,
    "gstin" TEXT,
    "from" DATE,
    "until" DATE,
    "correctedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gst_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gst_rules_key_from_idx" ON "gst_rules"("key", "from");

-- CreateIndex
CREATE INDEX "gst_registrations_organizationId_branchId_createdAt_idx" ON "gst_registrations"("organizationId", "branchId", "createdAt");

-- AddForeignKey
ALTER TABLE "gst_registrations" ADD CONSTRAINT "gst_registrations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
