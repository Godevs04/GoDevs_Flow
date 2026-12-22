-- CHECK constraints Prisma cannot express. Idempotent (drop, then add): applied after every migration with
-- prisma/rls.sql by scripts/apply-rls.mjs. One file per module; name constraints <table>_<rule>_chk.

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_prices_chk;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_prices_chk
  CHECK ("priceMonthlyMinor" >= 0 AND "priceAnnualMinor" >= 0 AND "setupFeeMinor" >= 0 AND "trialDays" >= 0);

ALTER TABLE module_definitions DROP CONSTRAINT IF EXISTS module_definitions_prices_chk;
ALTER TABLE module_definitions ADD CONSTRAINT module_definitions_prices_chk CHECK ("priceMonthlyMinor" >= 0 AND "priceAnnualMinor" >= 0);

ALTER TABLE sequences DROP CONSTRAINT IF EXISTS sequences_value_chk;
ALTER TABLE sequences ADD CONSTRAINT sequences_value_chk CHECK (value >= 0);

ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_ranges_chk;
ALTER TABLE business_settings ADD CONSTRAINT business_settings_ranges_chk CHECK (
  "fyStartMonth" BETWEEN 1 AND 12 AND "cashierDiscountLimitRate" BETWEEN 0 AND 10000
  AND "loyaltyPointsPer100" >= 0 AND "loyaltyPointValueMinor" >= 0 AND "ewayBillThresholdMinor" >= 0
);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_lower_chk;
ALTER TABLE users ADD CONSTRAINT users_email_lower_chk CHECK (email = lower(email));
ALTER TABLE platform_users DROP CONSTRAINT IF EXISTS platform_users_email_lower_chk;
ALTER TABLE platform_users ADD CONSTRAINT platform_users_email_lower_chk CHECK (email = lower(email));
