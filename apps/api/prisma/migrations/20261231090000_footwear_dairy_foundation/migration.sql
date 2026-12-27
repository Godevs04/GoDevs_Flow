-- Additive only: new tables, new columns that are empty or have a default, and new values of three lists. No existing row is rewritten.
-- Item facts of a trade, trade settings, batch state, quarantine, transfer requests, agreed prices, sales orders, size runs.
-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('active', 'quarantined', 'recalled');

-- CreateEnum
CREATE TYPE "StockHoldStatus" AS ENUM ('open', 'released', 'written_off', 'returned_to_supplier');

-- CreateEnum
CREATE TYPE "ReturnCondition" AS ENUM ('saleable', 'damaged', 'quarantine');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('draft', 'confirmed', 'part_fulfilled', 'fulfilled', 'closed', 'cancelled');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockTransferStatus" ADD VALUE 'requested';
ALTER TYPE "StockTransferStatus" ADD VALUE 'approved';
ALTER TYPE "StockTransferStatus" ADD VALUE 'rejected';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockHolderKind" ADD VALUE 'sales_order';
ALTER TYPE "StockHolderKind" ADD VALUE 'quality_hold';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "details" JSONB,
ADD COLUMN     "minAdvertisedMinor" BIGINT;

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "tradeConfig" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "priceListId" UUID;

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "bestBeforeDate" TIMESTAMPTZ(3),
ADD COLUMN     "packedDate" TIMESTAMPTZ(3),
ADD COLUMN     "status" "BatchStatus" NOT NULL DEFAULT 'active',
ADD COLUMN     "statusAt" TIMESTAMPTZ(3),
ADD COLUMN     "statusBy" UUID,
ADD COLUMN     "statusReason" TEXT,
ADD COLUMN     "supplierId" UUID;

-- AlterTable
ALTER TABLE "stock_transfers" ADD COLUMN     "decidedAt" TIMESTAMPTZ(3),
ADD COLUMN     "decidedBy" UUID,
ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "dispatchedAt" TIMESTAMPTZ(3),
ADD COLUMN     "requestedAt" TIMESTAMPTZ(3),
ADD COLUMN     "requestedBy" UUID;

-- AlterTable
ALTER TABLE "stock_transfer_lines" ADD COLUMN     "damagedQtyMilli" INTEGER,
ADD COLUMN     "receivedQtyMilli" INTEGER,
ADD COLUMN     "requestedQtyMilli" INTEGER;

-- AlterTable
ALTER TABLE "stock_reservations" ADD COLUMN     "batchId" UUID;

-- AlterTable
ALTER TABLE "platform_billing_settings" ADD COLUMN     "openIndustries" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "purchase_receipt_lines" ADD COLUMN     "bestBeforeDate" TIMESTAMPTZ(3),
ADD COLUMN     "packedDate" TIMESTAMPTZ(3),
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "rejectedQtyMilli" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sales_invoice_lines" ADD COLUMN     "returnCondition" "ReturnCondition";

-- CreateTable
CREATE TABLE "size_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "sizes" JSONB NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "size_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_lists" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "minOrderQtyMilli" BIGINT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_list_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "priceListId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "minQtyMilli" BIGINT NOT NULL DEFAULT 0,
    "priceMinor" BIGINT NOT NULL,

    CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_holds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "batchId" UUID,
    "qtyMilli" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "StockHoldStatus" NOT NULL DEFAULT 'open',
    "refKind" TEXT,
    "refId" UUID,
    "refNumber" TEXT,
    "createdBy" UUID,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "resultKind" TEXT,
    "resultId" UUID,
    "resultNumber" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'draft',
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "customerRef" TEXT,
    "promisedAt" TIMESTAMPTZ(3),
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "closedReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "discountRate" INTEGER NOT NULL DEFAULT 0,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "fulfilledQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "heldQtyMilli" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "size_runs_organizationId_id_key" ON "size_runs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "size_runs_organizationId_name_key" ON "size_runs"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "price_lists_organizationId_id_key" ON "price_lists"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "price_lists_organizationId_name_key" ON "price_lists"("organizationId", "name");

-- CreateIndex
CREATE INDEX "price_list_items_organizationId_productId_idx" ON "price_list_items"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "price_list_items_priceListId_productId_minQtyMilli_key" ON "price_list_items"("priceListId", "productId", "minQtyMilli");

-- CreateIndex
CREATE INDEX "stock_holds_organizationId_status_createdAt_idx" ON "stock_holds"("organizationId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "stock_holds_organizationId_batchId_idx" ON "stock_holds"("organizationId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_holds_organizationId_id_key" ON "stock_holds"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_holds_organizationId_number_key" ON "stock_holds"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "stock_holds_organizationId_idempotencyKey_key" ON "stock_holds"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "sales_orders_organizationId_status_date_idx" ON "sales_orders"("organizationId", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_organizationId_customerId_date_idx" ON "sales_orders"("organizationId", "customerId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_organizationId_id_key" ON "sales_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_organizationId_number_key" ON "sales_orders"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_organizationId_idempotencyKey_key" ON "sales_orders"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "sales_order_lines_organizationId_productId_idx" ON "sales_order_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_organizationId_id_key" ON "sales_order_lines"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_orderId_lineNo_key" ON "sales_order_lines"("orderId", "lineNo");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_organizationId_priceListId_fkey" FOREIGN KEY ("organizationId", "priceListId") REFERENCES "price_lists"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_organizationId_priceListId_fkey" FOREIGN KEY ("organizationId", "priceListId") REFERENCES "price_lists"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holds" ADD CONSTRAINT "stock_holds_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holds" ADD CONSTRAINT "stock_holds_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holds" ADD CONSTRAINT "stock_holds_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holds" ADD CONSTRAINT "stock_holds_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "sales_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

