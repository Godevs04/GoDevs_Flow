-- Additive: what became of each email that GoDevsFlow itself sends. Neither the address (only a keyed fingerprint) nor any text is kept.
-- CreateEnum
CREATE TYPE "SystemMailStatus" AS ENUM ('queued', 'sent', 'failed', 'refused');

-- CreateTable
CREATE TABLE "system_mails" (
    "id" UUID NOT NULL,
    "template" TEXT NOT NULL,
    "organizationId" UUID,
    "userId" UUID,
    "addressHash" TEXT,
    "unconfirmed" BOOLEAN NOT NULL DEFAULT false,
    "dedupeKey" TEXT,
    "status" "SystemMailStatus" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure" TEXT,
    "detail" TEXT,
    "service" TEXT,
    "providerId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "system_mails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "system_mails_dedupeKey_key" ON "system_mails"("dedupeKey");

-- CreateIndex
CREATE INDEX "system_mails_createdAt_idx" ON "system_mails"("createdAt");

-- CreateIndex
CREATE INDEX "system_mails_status_updatedAt_idx" ON "system_mails"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "system_mails_addressHash_createdAt_idx" ON "system_mails"("addressHash", "createdAt");
