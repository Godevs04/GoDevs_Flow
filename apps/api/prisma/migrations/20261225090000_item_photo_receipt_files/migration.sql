-- Additive only: three empty columns on items and one more kind of document. No existing row is rewritten.
-- AlterEnum
ALTER TYPE "DocEntityType" ADD VALUE 'purchase_receipt';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "imageKey" TEXT,
ADD COLUMN     "imageMime" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "products_organizationId_idempotencyKey_key" ON "products"("organizationId", "idempotencyKey");
