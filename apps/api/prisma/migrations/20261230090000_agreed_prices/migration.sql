-- Additive: a subscription keeps the price it was agreed at, like its limits and features. A later change of the plan's
-- price then changes nothing for the customers it already has.
ALTER TABLE "subscriptions" ADD COLUMN "priceMonthlyMinor" BIGINT, ADD COLUMN "priceAnnualMinor" BIGINT;

-- Every present subscription keeps the price its plan has now. Run this BEFORE a price in the catalogue is changed.
UPDATE "subscriptions" s SET "priceMonthlyMinor" = p."priceMonthlyMinor", "priceAnnualMinor" = p."priceAnnualMinor"
  FROM "subscription_plans" p WHERE p."id" = s."planId";

-- For new installations only: no company form and no GST that nobody has entered. The present settings stay as they are.
ALTER TABLE "platform_billing_settings" ALTER COLUMN "legalName" SET DEFAULT 'TeamGoDevs', ALTER COLUMN "gstRate" SET DEFAULT 0;
