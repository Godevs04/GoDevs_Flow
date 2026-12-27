-- Catalogue rules (see prisma/schema/catalog.prisma). Idempotent: drop, then add.

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_money_chk;
ALTER TABLE products ADD CONSTRAINT products_money_chk CHECK (
  "salePriceMinor" >= 0 AND "purchasePriceMinor" >= 0 AND "avgCostMinor" >= 0
  AND coalesce("mrpMinor", 0) >= 0 AND coalesce("wholesalePriceMinor", 0) >= 0 AND coalesce("offerPriceMinor", 0) >= 0
);
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_rates_chk;
ALTER TABLE products ADD CONSTRAINT products_rates_chk CHECK ("taxRate" BETWEEN 0 AND 10000 AND "cessRate" BETWEEN 0 AND 10000);
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_qty_chk;
ALTER TABLE products ADD CONSTRAINT products_qty_chk CHECK ("reorderLevelMilli" >= 0 AND "reorderQtyMilli" >= 0 AND coalesce("warrantyMonths", 0) >= 0);
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_plu_chk;
ALTER TABLE products ADD CONSTRAINT products_plu_chk CHECK ("pluCode" IS NULL OR "pluCode" ~ '^[0-9]{6}$');
-- A service is never stocked; a weighed item is never serialised.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_kind_chk;
ALTER TABLE products ADD CONSTRAINT products_kind_chk CHECK (
  (kind <> 'service' OR (NOT "trackInventory" AND tracking = 'none')) AND NOT ("isWeighed" AND tracking = 'serial')
);
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_offer_chk;
ALTER TABLE products ADD CONSTRAINT products_offer_chk CHECK ("offerFrom" IS NULL OR "offerTo" IS NULL OR "offerFrom" <= "offerTo");

ALTER TABLE recipe_ingredients DROP CONSTRAINT IF EXISTS recipe_ingredients_qty_chk;
ALTER TABLE recipe_ingredients ADD CONSTRAINT recipe_ingredients_qty_chk CHECK ("qtyMilli" > 0 AND "wastageRate" BETWEEN 0 AND 9000);

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_min_advertised_chk;
ALTER TABLE products ADD CONSTRAINT products_min_advertised_chk CHECK (coalesce("minAdvertisedMinor", 0) >= 0);
