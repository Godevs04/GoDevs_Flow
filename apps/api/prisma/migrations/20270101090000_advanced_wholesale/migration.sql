-- Additive only: new tables, and new columns that are empty or have a default. No existing row is rewritten, and the version before this one works on it.
-- Dealer classes and terms, price list rules, versions and assignments, orders from quotations, further item pictures, expiry notices.
-- CreateEnum
CREATE TYPE "PriceListVersionStatus" AS ENUM ('pending', 'active', 'replaced', 'rejected');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "dealerClassId" UUID,
ADD COLUMN     "discountRate" INTEGER;

-- AlterTable
ALTER TABLE "price_lists" ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "convertedOrderId" UUID,
ADD COLUMN     "convertedOrderNumber" TEXT;

-- AlterTable
ALTER TABLE "sales_invoice_lines" ADD COLUMN     "priceListId" UUID;

-- AlterTable
ALTER TABLE "sales_order_lines" ADD COLUMN     "discountMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "priceListId" UUID;

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "creditApprovedBy" UUID,
ADD COLUMN     "creditApprovedByName" TEXT,
ADD COLUMN     "quotationId" UUID,
ADD COLUMN     "quotationNumber" TEXT;

-- CreateTable
CREATE TABLE "product_images" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_classes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "discountRate" INTEGER NOT NULL DEFAULT 0,
    "creditLimitMinor" BIGINT,
    "creditDays" INTEGER,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dealer_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_branches" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "customerId" UUID NOT NULL,
    "branchId" UUID NOT NULL,

    CONSTRAINT "dealer_branches_pkey" PRIMARY KEY ("customerId","branchId")
);

-- CreateTable
CREATE TABLE "price_list_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "priceListId" UUID NOT NULL,
    "customerId" UUID,
    "dealerClassId" UUID,

    CONSTRAINT "price_list_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_list_rules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "priceListId" UUID NOT NULL,
    "categoryId" UUID,
    "minQtyMilli" BIGINT NOT NULL DEFAULT 0,
    "discountRate" INTEGER NOT NULL,

    CONSTRAINT "price_list_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_list_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "priceListId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PriceListVersionStatus" NOT NULL DEFAULT 'active',
    "content" JSONB NOT NULL,
    "note" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "decidedBy" UUID,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_list_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expiry_subscriptions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "branchId" UUID,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expiry_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expiry_notices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "batchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "stepDays" INTEGER NOT NULL,
    "expiryDate" TIMESTAMPTZ(3) NOT NULL,
    "qtyMilli" BIGINT NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expiry_notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_images_organizationId_productId_position_idx" ON "product_images"("organizationId", "productId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "product_images_organizationId_key_key" ON "product_images"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_classes_organizationId_id_key" ON "dealer_classes"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_classes_organizationId_name_key" ON "dealer_classes"("organizationId", "name");

-- CreateIndex
CREATE INDEX "dealer_branches_organizationId_branchId_idx" ON "dealer_branches"("organizationId", "branchId");

-- CreateIndex
CREATE INDEX "price_list_assignments_organizationId_customerId_idx" ON "price_list_assignments"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "price_list_assignments_organizationId_dealerClassId_idx" ON "price_list_assignments"("organizationId", "dealerClassId");

-- CreateIndex
CREATE UNIQUE INDEX "price_list_assignments_priceListId_customerId_key" ON "price_list_assignments"("priceListId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "price_list_assignments_priceListId_dealerClassId_key" ON "price_list_assignments"("priceListId", "dealerClassId");

-- CreateIndex
CREATE INDEX "price_list_rules_organizationId_priceListId_idx" ON "price_list_rules"("organizationId", "priceListId");

-- CreateIndex
CREATE INDEX "price_list_rules_organizationId_categoryId_idx" ON "price_list_rules"("organizationId", "categoryId");

-- CreateIndex
CREATE INDEX "price_list_versions_organizationId_status_idx" ON "price_list_versions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "price_list_versions_priceListId_version_key" ON "price_list_versions"("priceListId", "version");

-- CreateIndex
CREATE INDEX "expiry_subscriptions_organizationId_userId_idx" ON "expiry_subscriptions"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "expiry_notices_organizationId_createdAt_idx" ON "expiry_notices"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "expiry_notices_organizationId_batchId_warehouseId_stepDays__key" ON "expiry_notices"("organizationId", "batchId", "warehouseId", "stepDays", "expiryDate");

-- CreateIndex
CREATE INDEX "customers_organizationId_dealerClassId_idx" ON "customers"("organizationId", "dealerClassId");

-- CreateIndex
CREATE INDEX "sales_orders_organizationId_quotationId_idx" ON "sales_orders"("organizationId", "quotationId");

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_organizationId_dealerClassId_fkey" FOREIGN KEY ("organizationId", "dealerClassId") REFERENCES "dealer_classes"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_branches" ADD CONSTRAINT "dealer_branches_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_branches" ADD CONSTRAINT "dealer_branches_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_assignments" ADD CONSTRAINT "price_list_assignments_organizationId_priceListId_fkey" FOREIGN KEY ("organizationId", "priceListId") REFERENCES "price_lists"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_assignments" ADD CONSTRAINT "price_list_assignments_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_assignments" ADD CONSTRAINT "price_list_assignments_organizationId_dealerClassId_fkey" FOREIGN KEY ("organizationId", "dealerClassId") REFERENCES "dealer_classes"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_rules" ADD CONSTRAINT "price_list_rules_organizationId_priceListId_fkey" FOREIGN KEY ("organizationId", "priceListId") REFERENCES "price_lists"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_rules" ADD CONSTRAINT "price_list_rules_organizationId_categoryId_fkey" FOREIGN KEY ("organizationId", "categoryId") REFERENCES "categories"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_versions" ADD CONSTRAINT "price_list_versions_organizationId_priceListId_fkey" FOREIGN KEY ("organizationId", "priceListId") REFERENCES "price_lists"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expiry_subscriptions" ADD CONSTRAINT "expiry_subscriptions_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expiry_subscriptions" ADD CONSTRAINT "expiry_subscriptions_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expiry_notices" ADD CONSTRAINT "expiry_notices_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "batches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expiry_notices" ADD CONSTRAINT "expiry_notices_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

