-- Additive: an order of which the rest is not coming, and how much room an item's photo takes.
-- AlterEnum
ALTER TYPE "PurchaseOrderStatus" ADD VALUE 'closed';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "imageBytes" INTEGER;
