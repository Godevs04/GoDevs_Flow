-- Party rules (see prisma/schema/crm.prisma).

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_terms_chk;
ALTER TABLE customers ADD CONSTRAINT customers_terms_chk CHECK ("creditLimitMinor" >= 0 AND "creditDays" BETWEEN 0 AND 365 AND "loyaltyPoints" >= 0);

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_terms_chk;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_terms_chk CHECK ("paymentTermsDays" BETWEEN 0 AND 365);

ALTER TABLE price_lists DROP CONSTRAINT IF EXISTS price_lists_chk;
ALTER TABLE price_lists ADD CONSTRAINT price_lists_chk CHECK (coalesce("minOrderQtyMilli", 0) >= 0 AND ("startsAt" IS NULL OR "endsAt" IS NULL OR "startsAt" <= "endsAt"));
ALTER TABLE price_list_items DROP CONSTRAINT IF EXISTS price_list_items_chk;
ALTER TABLE price_list_items ADD CONSTRAINT price_list_items_chk CHECK ("priceMinor" >= 0 AND "minQtyMilli" >= 0);

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_dealer_chk;
ALTER TABLE customers ADD CONSTRAINT customers_dealer_chk CHECK ("discountRate" IS NULL OR "discountRate" BETWEEN 0 AND 10000);
ALTER TABLE dealer_classes DROP CONSTRAINT IF EXISTS dealer_classes_chk;
ALTER TABLE dealer_classes ADD CONSTRAINT dealer_classes_chk CHECK ("discountRate" BETWEEN 0 AND 10000 AND coalesce("creditLimitMinor", 0) >= 0 AND coalesce("creditDays", 0) BETWEEN 0 AND 365);
ALTER TABLE price_list_rules DROP CONSTRAINT IF EXISTS price_list_rules_chk;
ALTER TABLE price_list_rules ADD CONSTRAINT price_list_rules_chk CHECK ("discountRate" BETWEEN 0 AND 10000 AND "minQtyMilli" >= 0);
ALTER TABLE price_list_assignments DROP CONSTRAINT IF EXISTS price_list_assignments_chk;
ALTER TABLE price_list_assignments ADD CONSTRAINT price_list_assignments_chk CHECK (num_nonnulls("customerId", "dealerClassId") = 1);
