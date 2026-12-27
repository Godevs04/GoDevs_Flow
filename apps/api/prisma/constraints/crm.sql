-- Party rules (see prisma/schema/crm.prisma).

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_terms_chk;
ALTER TABLE customers ADD CONSTRAINT customers_terms_chk CHECK ("creditLimitMinor" >= 0 AND "creditDays" BETWEEN 0 AND 365 AND "loyaltyPoints" >= 0);

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_terms_chk;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_terms_chk CHECK ("paymentTermsDays" BETWEEN 0 AND 365);

ALTER TABLE price_lists DROP CONSTRAINT IF EXISTS price_lists_chk;
ALTER TABLE price_lists ADD CONSTRAINT price_lists_chk CHECK (coalesce("minOrderQtyMilli", 0) >= 0 AND ("startsAt" IS NULL OR "endsAt" IS NULL OR "startsAt" <= "endsAt"));
ALTER TABLE price_list_items DROP CONSTRAINT IF EXISTS price_list_items_chk;
ALTER TABLE price_list_items ADD CONSTRAINT price_list_items_chk CHECK ("priceMinor" >= 0 AND "minQtyMilli" >= 0);
