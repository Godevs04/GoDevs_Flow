-- LAST-BUT-ONE RESORT. Takes the two migrations of this release away again:
--   20261231090000_footwear_dairy_foundation and 20270101090000_advanced_wholesale
-- Only for a release that nobody has used yet: it stops by itself, and deletes nothing, once anything was entered in the new
-- tables or columns (orders, price lists, sizes, photos, expiry settings, held goods).
-- Never on live without the owner's yes and a fresh, verified backup. Usually it is not needed: the version before this
-- release runs on the new tables. Publish that version first, then run this, and then ALWAYS its rules step
-- (scripts/apply-rls.mjs of that version). Without that step the table "quotations" has lost its check on amounts.
-- See 08-RELEASE-EVIDENCE.md, section 5.
BEGIN;
SET LOCAL lock_timeout='5s';
-- Stops by itself when anything was entered in the new tables or columns. Then nothing is deleted.
DO $$
DECLARE used boolean; entry text[];
BEGIN
  FOREACH entry SLICE 1 IN ARRAY ARRAY[
    ['size_runs', 'true'],
    ['price_lists', 'true'],
    ['price_list_items', 'true'],
    ['stock_holds', 'true'],
    ['sales_orders', 'true'],
    ['sales_order_lines', 'true'],
    ['product_images', 'true'],
    ['dealer_classes', 'true'],
    ['dealer_branches', 'true'],
    ['price_list_assignments', 'true'],
    ['price_list_rules', 'true'],
    ['price_list_versions', 'true'],
    ['expiry_subscriptions', 'true'],
    ['expiry_notices', 'true'],
    ['products', '"details" IS NOT NULL'],
    ['products', '"minAdvertisedMinor" IS NOT NULL'],
    ['business_settings', '"tradeConfig" IS NOT NULL AND NOT ("tradeConfig" = ''{}'')'],
    ['customers', '"priceListId" IS NOT NULL'],
    ['batches', '"bestBeforeDate" IS NOT NULL'],
    ['batches', '"packedDate" IS NOT NULL'],
    ['batches', '"status" IS NOT NULL AND NOT ("status" = ''active'')'],
    ['batches', '"statusAt" IS NOT NULL'],
    ['batches', '"statusBy" IS NOT NULL'],
    ['batches', '"statusReason" IS NOT NULL'],
    ['batches', '"supplierId" IS NOT NULL'],
    ['stock_transfers', '"decidedAt" IS NOT NULL'],
    ['stock_transfers', '"decidedBy" IS NOT NULL'],
    ['stock_transfers', '"decisionNote" IS NOT NULL'],
    ['stock_transfers', '"dispatchedAt" IS NOT NULL'],
    ['stock_transfers', '"requestedAt" IS NOT NULL'],
    ['stock_transfers', '"requestedBy" IS NOT NULL'],
    ['stock_transfer_lines', '"damagedQtyMilli" IS NOT NULL'],
    ['stock_transfer_lines', '"receivedQtyMilli" IS NOT NULL'],
    ['stock_transfer_lines', '"requestedQtyMilli" IS NOT NULL'],
    ['stock_reservations', '"batchId" IS NOT NULL'],
    ['platform_billing_settings', '"openIndustries" IS NOT NULL AND NOT ("openIndustries" = ''{}'')'],
    ['purchase_receipt_lines', '"bestBeforeDate" IS NOT NULL'],
    ['purchase_receipt_lines', '"packedDate" IS NOT NULL'],
    ['purchase_receipt_lines', '"rejectReason" IS NOT NULL'],
    ['purchase_receipt_lines', '"rejectedQtyMilli" IS NOT NULL AND NOT ("rejectedQtyMilli" = 0)'],
    ['sales_invoice_lines', '"returnCondition" IS NOT NULL'],
    ['customers', '"dealerClassId" IS NOT NULL'],
    ['customers', '"discountRate" IS NOT NULL'],
    ['quotations', '"convertedOrderId" IS NOT NULL'],
    ['quotations', '"convertedOrderNumber" IS NOT NULL'],
    ['sales_invoice_lines', '"priceListId" IS NOT NULL']
  ] LOOP
    IF to_regclass('public.' || entry[1]) IS NULL THEN CONTINUE; END IF;
    BEGIN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE ', entry[1]) || entry[2] || ')' INTO used;
    EXCEPTION WHEN undefined_column THEN used := false; -- the migration had not come this far
    END;
    IF used THEN RAISE EXCEPTION 'Something was entered in % (%). Nothing was deleted.', entry[1], entry[2]; END IF;
  END LOOP;
END $$;
ALTER TABLE "products" DROP COLUMN IF EXISTS "details" CASCADE;
ALTER TABLE "products" DROP COLUMN IF EXISTS "minAdvertisedMinor" CASCADE;
ALTER TABLE "business_settings" DROP COLUMN IF EXISTS "tradeConfig" CASCADE;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "priceListId" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "bestBeforeDate" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "packedDate" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "status" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "statusAt" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "statusBy" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "statusReason" CASCADE;
ALTER TABLE "batches" DROP COLUMN IF EXISTS "supplierId" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "decidedAt" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "decidedBy" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "decisionNote" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "dispatchedAt" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "requestedAt" CASCADE;
ALTER TABLE "stock_transfers" DROP COLUMN IF EXISTS "requestedBy" CASCADE;
ALTER TABLE "stock_transfer_lines" DROP COLUMN IF EXISTS "damagedQtyMilli" CASCADE;
ALTER TABLE "stock_transfer_lines" DROP COLUMN IF EXISTS "receivedQtyMilli" CASCADE;
ALTER TABLE "stock_transfer_lines" DROP COLUMN IF EXISTS "requestedQtyMilli" CASCADE;
ALTER TABLE "stock_reservations" DROP COLUMN IF EXISTS "batchId" CASCADE;
ALTER TABLE "platform_billing_settings" DROP COLUMN IF EXISTS "openIndustries" CASCADE;
ALTER TABLE "purchase_receipt_lines" DROP COLUMN IF EXISTS "bestBeforeDate" CASCADE;
ALTER TABLE "purchase_receipt_lines" DROP COLUMN IF EXISTS "packedDate" CASCADE;
ALTER TABLE "purchase_receipt_lines" DROP COLUMN IF EXISTS "rejectReason" CASCADE;
ALTER TABLE "purchase_receipt_lines" DROP COLUMN IF EXISTS "rejectedQtyMilli" CASCADE;
ALTER TABLE "sales_invoice_lines" DROP COLUMN IF EXISTS "returnCondition" CASCADE;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "dealerClassId" CASCADE;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "discountRate" CASCADE;
ALTER TABLE "quotations" DROP COLUMN IF EXISTS "convertedOrderId" CASCADE;
ALTER TABLE "quotations" DROP COLUMN IF EXISTS "convertedOrderNumber" CASCADE;
ALTER TABLE "sales_invoice_lines" DROP COLUMN IF EXISTS "priceListId" CASCADE;
DROP TABLE IF EXISTS "size_runs", "price_lists", "price_list_items", "stock_holds", "sales_orders", "sales_order_lines", "product_images", "dealer_classes", "dealer_branches", "price_list_assignments", "price_list_rules", "price_list_versions", "expiry_subscriptions", "expiry_notices" CASCADE;
DROP TYPE IF EXISTS "BatchStatus";
DROP TYPE IF EXISTS "StockHoldStatus";
DROP TYPE IF EXISTS "ReturnCondition";
DROP TYPE IF EXISTS "SalesOrderStatus";
DROP TYPE IF EXISTS "PriceListVersionStatus";
DELETE FROM _prisma_migrations WHERE migration_name IN ('20261231090000_footwear_dairy_foundation','20270101090000_advanced_wholesale');
COMMIT;
