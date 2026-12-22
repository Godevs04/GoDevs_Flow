-- Salon & spa pack CHECK constraints. Idempotent: applied after every migration by scripts/apply-rls.mjs.

ALTER TABLE salon_service_configs DROP CONSTRAINT IF EXISTS salon_service_configs_rate_chk;
ALTER TABLE salon_service_configs ADD CONSTRAINT salon_service_configs_rate_chk CHECK ("commissionRate" BETWEEN 0 AND 10000);

ALTER TABLE salon_package_plans DROP CONSTRAINT IF EXISTS salon_package_plans_validity_chk;
ALTER TABLE salon_package_plans ADD CONSTRAINT salon_package_plans_validity_chk CHECK ("validityDays" > 0);

ALTER TABLE salon_package_plan_items DROP CONSTRAINT IF EXISTS salon_package_plan_items_sessions_chk;
ALTER TABLE salon_package_plan_items ADD CONSTRAINT salon_package_plan_items_sessions_chk CHECK (sessions > 0);

ALTER TABLE salon_packages DROP CONSTRAINT IF EXISTS salon_packages_amounts_chk;
ALTER TABLE salon_packages ADD CONSTRAINT salon_packages_amounts_chk CHECK (
  "priceMinor" >= 0 AND "taxableMinor" >= 0 AND "taxableMinor" <= "priceMinor" AND ("expiresAt" IS NULL OR "expiresAt" > "soldAt")
);

-- Sessions can never be over-drawn, whatever the code does.
ALTER TABLE salon_package_items DROP CONSTRAINT IF EXISTS salon_package_items_used_chk;
ALTER TABLE salon_package_items ADD CONSTRAINT salon_package_items_used_chk CHECK (
  sessions > 0 AND used >= 0 AND used <= sessions AND "sessionValueMinor" >= 0
);

ALTER TABLE salon_package_redemptions DROP CONSTRAINT IF EXISTS salon_package_redemptions_value_chk;
ALTER TABLE salon_package_redemptions ADD CONSTRAINT salon_package_redemptions_value_chk CHECK ("sessionValueMinor" >= 0);

ALTER TABLE salon_membership_plans DROP CONSTRAINT IF EXISTS salon_membership_plans_rate_chk;
ALTER TABLE salon_membership_plans ADD CONSTRAINT salon_membership_plans_rate_chk CHECK ("discountRate" BETWEEN 1 AND 5000 AND "validityDays" > 0);

ALTER TABLE salon_memberships DROP CONSTRAINT IF EXISTS salon_memberships_period_chk;
ALTER TABLE salon_memberships ADD CONSTRAINT salon_memberships_period_chk CHECK ("discountRate" BETWEEN 0 AND 10000 AND "startsAt" < "endsAt");
