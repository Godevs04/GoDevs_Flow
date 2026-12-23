-- Plan features, add-ons, usage, exceptions and the public API.
-- New tables and columns only: no row is deleted and no amount, invoice or business record is touched.
-- Orders may now be for an add-on, so "requestedModuleId" may be empty; every existing order keeps its value.

-- CreateEnum
CREATE TYPE "AddonKind" AS ENUM ('capacity', 'feature', 'usage', 'enterprise');

-- CreateEnum
CREATE TYPE "AddonBilling" AS ENUM ('recurring', 'one_time', 'contract');

-- CreateEnum
CREATE TYPE "AddonSource" AS ENUM ('purchase', 'contract');

-- CreateEnum
CREATE TYPE "UpgradeSignalKind" AS ENUM ('refused', 'limit', 'followed');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('active', 'paused', 'failing');

-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('waiting', 'delivered', 'failed');

-- AlterTable
ALTER TABLE "marketplace_orders" ADD COLUMN     "addonId" UUID,
ADD COLUMN     "addonQuantity" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "requestedModuleId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "client" TEXT;

-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN     "features" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "publishedAt" TIMESTAMPTZ(3),
ADD COLUMN     "selfService" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "features" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "addon_definitions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "AddonKind" NOT NULL,
    "billing" "AddonBilling" NOT NULL,
    "grants" JSONB NOT NULL,
    "priceMonthlyMinor" BIGINT,
    "priceAnnualMinor" BIGINT,
    "priceOnceMinor" BIGINT,
    "validDays" INTEGER,
    "maxQuantity" INTEGER NOT NULL DEFAULT 1,
    "status" "PlanStatus" NOT NULL DEFAULT 'draft',
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "addon_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addon_subscriptions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "addonId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "source" "AddonSource" NOT NULL,
    "grants" JSONB NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3),
    "removeAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "orderId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "addon_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlement_overrides" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "feature" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3),
    "createdBy" JSONB NOT NULL,
    "endedBy" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entitlement_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "meter" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "quantity" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("organizationId","meter","period")
);

-- CreateTable
CREATE TABLE "usage_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "meter" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "quantity" BIGINT NOT NULL,
    "reason" TEXT,
    "actor" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upgrade_signals" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "feature" TEXT NOT NULL,
    "kind" "UpgradeSignalKind" NOT NULL,
    "userId" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upgrade_signals_pkey" PRIMARY KEY ("organizationId","feature","kind","userId","day")
);

-- CreateTable
CREATE TABLE "upgrade_dismissals" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upgrade_dismissals_pkey" PRIMARY KEY ("organizationId","userId","key")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "scopes" TEXT[],
    "branchIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "createdBy" UUID NOT NULL,
    "createdByName" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "lastUsedAt" TIMESTAMPTZ(3),
    "replacesId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "keyId" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_endpoints" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "url" TEXT NOT NULL,
    "events" TEXT[],
    "secret" TEXT NOT NULL,
    "status" "WebhookStatus" NOT NULL DEFAULT 'active',
    "failures" INTEGER NOT NULL DEFAULT 0,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "endpointId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'waiting',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "responseStatus" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "addon_definitions_code_key" ON "addon_definitions"("code");

-- CreateIndex
CREATE INDEX "addon_subscriptions_organizationId_endsAt_idx" ON "addon_subscriptions"("organizationId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "addon_subscriptions_organizationId_id_key" ON "addon_subscriptions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "addon_subscriptions_organizationId_orderId_key" ON "addon_subscriptions"("organizationId", "orderId");

-- CreateIndex
CREATE INDEX "entitlement_overrides_organizationId_endsAt_idx" ON "entitlement_overrides"("organizationId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "entitlement_overrides_organizationId_id_key" ON "entitlement_overrides"("organizationId", "id");

-- CreateIndex
CREATE INDEX "usage_events_organizationId_meter_period_idx" ON "usage_events"("organizationId", "meter", "period");

-- CreateIndex
CREATE UNIQUE INDEX "usage_events_organizationId_meter_key_key" ON "usage_events"("organizationId", "meter", "key");

-- CreateIndex
CREATE INDEX "upgrade_signals_at_idx" ON "upgrade_signals"("at");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_keyHash_key" ON "api_keys"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_organizationId_id_key" ON "api_keys"("organizationId", "id");

-- CreateIndex
CREATE INDEX "api_requests_organizationId_at_idx" ON "api_requests"("organizationId", "at" DESC);

-- CreateIndex
CREATE INDEX "api_requests_at_idx" ON "api_requests"("at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_endpoints_organizationId_id_key" ON "webhook_endpoints"("organizationId", "id");

-- CreateIndex
CREATE INDEX "webhook_deliveries_organizationId_createdAt_idx" ON "webhook_deliveries"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "webhook_deliveries_status_nextAttemptAt_idx" ON "webhook_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_endpointId_eventId_key" ON "webhook_deliveries"("endpointId", "eventId");

-- AddForeignKey
ALTER TABLE "addon_subscriptions" ADD CONSTRAINT "addon_subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_subscriptions" ADD CONSTRAINT "addon_subscriptions_addonId_fkey" FOREIGN KEY ("addonId") REFERENCES "addon_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlement_overrides" ADD CONSTRAINT "entitlement_overrides_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_signals" ADD CONSTRAINT "upgrade_signals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_dismissals" ADD CONSTRAINT "upgrade_dismissals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_requests" ADD CONSTRAINT "api_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organizationId_endpointId_fkey" FOREIGN KEY ("organizationId", "endpointId") REFERENCES "webhook_endpoints"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_orders" ADD CONSTRAINT "marketplace_orders_addonId_fkey" FOREIGN KEY ("addonId") REFERENCES "addon_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- existing plans and subscriptions

-- What each plan could do until now, written down as features. Starter is the exception the owner decided on
-- 24 December 2026: it has no phone app. Purchase orders were already left out of it.
UPDATE "subscription_plans" SET "features" = '{"storage.files_mb": null, "automation.runs": null, "messages.email": null, "messages.whatsapp": null}'::jsonb
  || CASE WHEN "code" = 'starter' THEN '{}'::jsonb ELSE '{"mobile.access": true, "purchasing.orders": true, "automation.approvals": true}'::jsonb END
  || CASE WHEN "code" IN ('professional', 'enterprise') THEN '{"api.public_access": true, "api.webhooks": true, "api.calls": null}'::jsonb ELSE '{}'::jsonb END;

-- Plans that customers could see stay visible. From now on only the separate publish action does this.
UPDATE "subscription_plans" SET "selfService" = false WHERE "code" IN ('enterprise', 'professional');
UPDATE "subscription_plans" SET "publishedAt" = now() WHERE "status" = 'active' AND "code" NOT IN ('enterprise', 'professional');

UPDATE "subscriptions" s SET "features" = p."features" FROM "subscription_plans" p WHERE p."id" = s."planId";
