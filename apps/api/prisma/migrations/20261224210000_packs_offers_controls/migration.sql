-- Additive only: new tables, and new columns that are empty or have a default. No existing row is rewritten.
-- Pack units, offers, goods without an MRP limit, a finer average cost, and changes of industry.
-- CreateEnum
CREATE TYPE "IndustryChangeBasis" AS ENUM ('trial', 'free', 'granted', 'policy');

-- CreateEnum
CREATE TYPE "IndustryChangeExtra" AS ENUM ('never', 'granted', 'always');

-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('multi_buy', 'buy_get', 'bundle', 'percent', 'amount');

-- CreateEnum
CREATE TYPE "PromotionStatus" AS ENUM ('draft', 'active', 'paused', 'ended');

-- CreateEnum
CREATE TYPE "PromotionCustomers" AS ENUM ('all', 'registered', 'retail', 'wholesale');

-- CreateEnum
CREATE TYPE "PromotionItemRole" AS ENUM ('buy', 'get');


-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "extraIndustryChanges" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "platform_billing_settings" ADD COLUMN     "industryChangeExtra" "IndustryChangeExtra" NOT NULL DEFAULT 'granted',
ADD COLUMN     "industryChangeMonths" INTEGER NOT NULL DEFAULT 12;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "avgCostMilli" BIGINT,
ADD COLUMN     "mrpExempt" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "purchase_order_lines" ADD COLUMN     "packName" TEXT,
ADD COLUMN     "packPriceMinor" BIGINT,
ADD COLUMN     "packQtyMilli" INTEGER,
ADD COLUMN     "packSizeMilli" INTEGER,
ADD COLUMN     "packUnitId" UUID;

-- AlterTable
ALTER TABLE "purchase_receipt_lines" ADD COLUMN     "packName" TEXT,
ADD COLUMN     "packPriceMinor" BIGINT,
ADD COLUMN     "packQtyMilli" INTEGER,
ADD COLUMN     "packSizeMilli" INTEGER,
ADD COLUMN     "packUnitId" UUID;

-- AlterTable
ALTER TABLE "quotation_lines" ADD COLUMN     "packName" TEXT,
ADD COLUMN     "packPriceMinor" BIGINT,
ADD COLUMN     "packQtyMilli" INTEGER,
ADD COLUMN     "packSizeMilli" INTEGER,
ADD COLUMN     "packUnitId" UUID;

-- AlterTable
ALTER TABLE "sales_invoice_lines" ADD COLUMN     "offerDiscountMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "packName" TEXT,
ADD COLUMN     "packPriceMinor" BIGINT,
ADD COLUMN     "packQtyMilli" INTEGER,
ADD COLUMN     "packSizeMilli" INTEGER,
ADD COLUMN     "packUnitId" UUID;

-- CreateTable
CREATE TABLE "product_units" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sizeMilli" INTEGER NOT NULL,
    "barcode" TEXT,
    "salePriceMinor" BIGINT,
    "mrpMinor" BIGINT,
    "forPurchase" BOOLEAN NOT NULL DEFAULT true,
    "forSale" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "industry_changes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "fromIndustry" TEXT NOT NULL,
    "toIndustry" TEXT NOT NULL,
    "basis" "IndustryChangeBasis" NOT NULL,
    "summary" JSONB NOT NULL,
    "changedBy" UUID,
    "changedByName" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "industry_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "status" "PromotionStatus" NOT NULL DEFAULT 'draft',
    "onBill" BOOLEAN NOT NULL DEFAULT false,
    "buyQty" INTEGER,
    "getQty" INTEGER,
    "priceMinor" BIGINT,
    "rate" INTEGER,
    "amountMinor" BIGINT,
    "maxDiscountMinor" BIGINT,
    "minBillMinor" BIGINT,
    "minQty" INTEGER,
    "maxPerBill" INTEGER,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "fromMinute" INTEGER,
    "toMinute" INTEGER,
    "branchIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "customers" "PromotionCustomers" NOT NULL DEFAULT 'all',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "promotionId" UUID NOT NULL,
    "role" "PromotionItemRole" NOT NULL DEFAULT 'buy',
    "productId" UUID,
    "categoryId" UUID,
    "qty" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "promotion_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_promotions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "promotionId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "times" INTEGER NOT NULL DEFAULT 1,
    "savingMinor" BIGINT NOT NULL,

    CONSTRAINT "sales_invoice_promotions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_units_organizationId_id_key" ON "product_units"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_units_productId_name_key" ON "product_units"("productId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "product_units_organizationId_barcode_key" ON "product_units"("organizationId", "barcode");

-- CreateIndex
CREATE INDEX "industry_changes_organizationId_at_idx" ON "industry_changes"("organizationId", "at" DESC);

-- CreateIndex
CREATE INDEX "promotions_organizationId_status_idx" ON "promotions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_organizationId_id_key" ON "promotions"("organizationId", "id");

-- CreateIndex
CREATE INDEX "promotion_items_organizationId_promotionId_idx" ON "promotion_items"("organizationId", "promotionId");

-- CreateIndex
CREATE INDEX "sales_invoice_promotions_organizationId_promotionId_idx" ON "sales_invoice_promotions"("organizationId", "promotionId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_promotions_invoiceId_promotionId_key" ON "sales_invoice_promotions"("invoiceId", "promotionId");

-- AddForeignKey
ALTER TABLE "product_units" ADD CONSTRAINT "product_units_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "industry_changes" ADD CONSTRAINT "industry_changes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_organizationId_promotionId_fkey" FOREIGN KEY ("organizationId", "promotionId") REFERENCES "promotions"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_organizationId_categoryId_fkey" FOREIGN KEY ("organizationId", "categoryId") REFERENCES "categories"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_promotions" ADD CONSTRAINT "sales_invoice_promotions_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_promotions" ADD CONSTRAINT "sales_invoice_promotions_organizationId_promotionId_fkey" FOREIGN KEY ("organizationId", "promotionId") REFERENCES "promotions"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Rules the application relies on
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_pack_check" CHECK (num_nonnulls("packName", "packSizeMilli", "packQtyMilli", "packPriceMinor") IN (0, 4) AND ("packSizeMilli" IS NULL OR ("packSizeMilli" > 0 AND "packQtyMilli" > 0 AND "packPriceMinor" >= 0)));
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_pack_check" CHECK (num_nonnulls("packName", "packSizeMilli", "packQtyMilli", "packPriceMinor") IN (0, 4) AND ("packSizeMilli" IS NULL OR ("packSizeMilli" > 0 AND "packQtyMilli" > 0 AND "packPriceMinor" >= 0)));
ALTER TABLE "purchase_receipt_lines" ADD CONSTRAINT "purchase_receipt_lines_pack_check" CHECK (num_nonnulls("packName", "packSizeMilli", "packQtyMilli", "packPriceMinor") IN (0, 4) AND ("packSizeMilli" IS NULL OR ("packSizeMilli" > 0 AND "packQtyMilli" > 0 AND "packPriceMinor" >= 0)));
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_pack_check" CHECK (num_nonnulls("packName", "packSizeMilli", "packQtyMilli", "packPriceMinor") IN (0, 4) AND ("packSizeMilli" IS NULL OR ("packSizeMilli" > 0 AND "packQtyMilli" > 0 AND "packPriceMinor" >= 0)));
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_offer_check" CHECK ("offerDiscountMinor" >= 0 AND "offerDiscountMinor" <= "discountMinor");
ALTER TABLE "product_units" ADD CONSTRAINT "product_units_size_check" CHECK ("sizeMilli" > 0);
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_values_check" CHECK (
  ("rate" IS NULL OR "rate" BETWEEN 1 AND 10000) AND ("buyQty" IS NULL OR "buyQty" > 0) AND ("getQty" IS NULL OR "getQty" > 0) AND ("maxPerBill" IS NULL OR "maxPerBill" > 0)
  AND ("priceMinor" IS NULL OR "priceMinor" >= 0) AND ("amountMinor" IS NULL OR "amountMinor" > 0) AND ("endsAt" IS NULL OR "startsAt" IS NULL OR "endsAt" > "startsAt"));
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_target_check" CHECK (num_nonnulls("productId", "categoryId") = 1 AND "qty" > 0);
ALTER TABLE "sales_invoice_promotions" ADD CONSTRAINT "sales_invoice_promotions_saving_check" CHECK ("savingMinor" >= 0 AND "times" > 0);
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_extra_industry_changes_check" CHECK ("extraIndustryChanges" >= 0);
