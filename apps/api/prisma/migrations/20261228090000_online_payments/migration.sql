-- Online payments through Razorpay. New tables and new, empty columns only: no existing payment, invoice or plan is changed.
-- CreateEnum
CREATE TYPE "SaasOnlineOrderStatus" AS ENUM ('open', 'paid', 'closed');

-- CreateEnum
CREATE TYPE "SaasRefundStatus" AS ENUM ('pending', 'processed', 'failed');

-- AlterTable
ALTER TABLE "saas_payments" ADD COLUMN     "attention" TEXT,
ADD COLUMN     "attentionDoneAt" TIMESTAMPTZ(3),
ADD COLUMN     "attentionDoneBy" JSONB,
ADD COLUMN     "attentionNote" TEXT,
ADD COLUMN     "capturedAt" TIMESTAMPTZ(3),
ADD COLUMN     "channel" TEXT,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN     "gatewayPaymentId" TEXT,
ADD COLUMN     "onlineOrderId" UUID,
ADD COLUMN     "refundedMinor" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "saas_online_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "gatewayOrderId" TEXT,
    "testMode" BOOLEAN NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "SaasOnlineOrderStatus" NOT NULL DEFAULT 'open',
    "startedBy" JSONB,
    "nextCheckAt" TIMESTAMPTZ(3),
    "checks" INTEGER NOT NULL DEFAULT 0,
    "lastFailedAt" TIMESTAMPTZ(3),
    "failureMailedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saas_online_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saas_payment_refunds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "paymentId" UUID NOT NULL,
    "gatewayRefundId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" "SaasRefundStatus" NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saas_payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_events" (
    "id" UUID NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "gatewayOrderId" TEXT,
    "gatewayPaymentId" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT,

    CONSTRAINT "gateway_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "saas_online_orders_gatewayOrderId_key" ON "saas_online_orders"("gatewayOrderId");

-- CreateIndex
CREATE INDEX "saas_online_orders_organizationId_invoiceId_idx" ON "saas_online_orders"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "saas_online_orders_nextCheckAt_idx" ON "saas_online_orders"("nextCheckAt");

-- CreateIndex
CREATE UNIQUE INDEX "saas_online_orders_organizationId_id_key" ON "saas_online_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "saas_payment_refunds_gatewayRefundId_key" ON "saas_payment_refunds"("gatewayRefundId");

-- CreateIndex
CREATE INDEX "saas_payment_refunds_organizationId_paymentId_idx" ON "saas_payment_refunds"("organizationId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_events_eventId_key" ON "gateway_events"("eventId");

-- CreateIndex
CREATE INDEX "gateway_events_handledAt_receivedAt_idx" ON "gateway_events"("handledAt", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "saas_payments_gatewayPaymentId_key" ON "saas_payments"("gatewayPaymentId");

-- CreateIndex
CREATE INDEX "saas_payments_organizationId_onlineOrderId_idx" ON "saas_payments"("organizationId", "onlineOrderId");

-- AddForeignKey
ALTER TABLE "saas_payments" ADD CONSTRAINT "saas_payments_organizationId_onlineOrderId_fkey" FOREIGN KEY ("organizationId", "onlineOrderId") REFERENCES "saas_online_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "saas_online_orders" ADD CONSTRAINT "saas_online_orders_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "saas_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_payment_refunds" ADD CONSTRAINT "saas_payment_refunds_organizationId_paymentId_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "saas_payments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

