-- CreateEnum
CREATE TYPE "DeletionKind" AS ENUM ('user', 'organization');

-- CreateEnum
CREATE TYPE "DeletionStatus" AS ENUM ('scheduled', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "account_deletion_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reference" TEXT NOT NULL,
    "kind" "DeletionKind" NOT NULL,
    "userId" UUID NOT NULL,
    "status" "DeletionStatus" NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_deletion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_deletion_requests_reference_key" ON "account_deletion_requests"("reference");

-- CreateIndex
CREATE INDEX "account_deletion_requests_organizationId_kind_status_idx" ON "account_deletion_requests"("organizationId", "kind", "status");

-- CreateIndex
CREATE INDEX "account_deletion_requests_status_dueAt_idx" ON "account_deletion_requests"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "account_deletion_requests_organizationId_id_key" ON "account_deletion_requests"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "account_deletion_requests" ADD CONSTRAINT "account_deletion_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

