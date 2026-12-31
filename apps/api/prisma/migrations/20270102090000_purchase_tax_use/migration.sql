-- Where the GST on a supplier's bill was booked. Every receipt so far was booked as credit, so that is the value of the old rows:
-- no figure, journal or report changes. PostgreSQL 11 and later keeps such a default in the catalogue and does not rewrite the table.
-- CreateEnum
CREATE TYPE "PurchaseTaxUse" AS ENUM ('credit', 'cost');

-- AlterTable
ALTER TABLE "purchase_receipts" ADD COLUMN     "taxUse" "PurchaseTaxUse" NOT NULL DEFAULT 'credit';
