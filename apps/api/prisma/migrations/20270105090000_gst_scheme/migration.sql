-- How a registered business works with GST: regular, at a rate without credit, or under composition.
-- One new type and three new columns. Every existing business starts as 'regular', which is how the program treated all of them.
-- Existing bills, journals and figures do not change.
-- Way back: an older server ignores the columns. A business that chose composition would then print GST again, so look for those first.

-- CreateEnum
CREATE TYPE "GstScheme" AS ENUM ('regular', 'no_credit', 'composition');

-- AlterTable
ALTER TABLE "gst_registrations" ADD COLUMN     "scheme" "GstScheme";

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "gstScheme" "GstScheme" NOT NULL DEFAULT 'regular';

-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN     "sellerScheme" "GstScheme";

