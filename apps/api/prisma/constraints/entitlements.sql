-- Plans, add-ons, usage and the public API. Idempotent; applied after rls.sql by scripts/apply-rls.mjs, as the schema owner.

-- Published means a customer can see it, so only something active can be published.
ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_published_chk;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_published_chk CHECK (("publishedAt" IS NULL OR status = 'active') AND jsonb_typeof(features) = 'object');
ALTER TABLE addon_definitions DROP CONSTRAINT IF EXISTS addon_definitions_chk;
ALTER TABLE addon_definitions ADD CONSTRAINT addon_definitions_chk CHECK (
  ("publishedAt" IS NULL OR (status = 'active' AND billing <> 'contract'))
  AND jsonb_typeof(grants) = 'object' AND "maxQuantity" BETWEEN 1 AND 1000 AND ("validDays" IS NULL OR "validDays" BETWEEN 1 AND 3650)
  AND coalesce("priceMonthlyMinor", 0) >= 0 AND coalesce("priceAnnualMinor", 0) >= 0 AND coalesce("priceOnceMinor", 0) >= 0
);
ALTER TABLE addon_subscriptions DROP CONSTRAINT IF EXISTS addon_subscriptions_chk;
ALTER TABLE addon_subscriptions ADD CONSTRAINT addon_subscriptions_chk CHECK (quantity BETWEEN 1 AND 1000 AND ("endsAt" IS NULL OR "endsAt" >= "startsAt"));
ALTER TABLE entitlement_overrides DROP CONSTRAINT IF EXISTS entitlement_overrides_chk;
ALTER TABLE entitlement_overrides ADD CONSTRAINT entitlement_overrides_chk CHECK (("endsAt" IS NULL OR "endsAt" >= "startsAt") AND length(reason) >= 3);
ALTER TABLE usage_counters DROP CONSTRAINT IF EXISTS usage_counters_chk;
ALTER TABLE usage_counters ADD CONSTRAINT usage_counters_chk CHECK (quantity >= 0 AND period ~ '^\d{4}-\d{2}$');
ALTER TABLE webhook_endpoints DROP CONSTRAINT IF EXISTS webhook_endpoints_chk;
ALTER TABLE webhook_endpoints ADD CONSTRAINT webhook_endpoints_chk CHECK (url ~ '^https?://' AND failures >= 0);

-- What was counted stays counted: a mistake is corrected by another row. An exception can only be ended.
REVOKE UPDATE, DELETE ON TABLE public.usage_events FROM :"app_role";
REVOKE UPDATE, DELETE ON TABLE public.entitlement_overrides FROM :"app_role";
GRANT UPDATE ("endsAt", "endedBy") ON TABLE public.entitlement_overrides TO :"app_role";
REVOKE DELETE ON TABLE public.addon_subscriptions, public.usage_counters FROM :"app_role";
