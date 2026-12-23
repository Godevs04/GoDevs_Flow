-- Additive: one setting, off for everyone, and three columns that identify a supplier's bill. No amount, date, stock
-- or posting is changed. Existing receipts get the identity of the bill number they already have; where one bill was
-- entered more than once, the later ones become part 2, 3 and so on, so nothing already saved is refused.

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "requirePurchaseOrder" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "purchase_receipts" ADD COLUMN     "billKey" TEXT,
ADD COLUMN     "billPart" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "billYear" INTEGER;

-- The same rules as billKey and billYear in packages/shared/src/billing/purchase.ts.
WITH keyed AS (
  SELECT id, "organizationId" AS org, "supplierId" AS supplier, date,
         regexp_replace(regexp_replace(regexp_replace(upper(normalize("supplierInvoiceNo", NFKC)), '[^[:alnum:]]+', '-', 'g'), '(?<![0-9])-|-(?![0-9])', '', 'g'), '(^|[^0-9])0+(?=[0-9])', '\1', 'g') AS key,
         extract(year FROM (coalesce("supplierInvoiceDate", date) AT TIME ZONE 'Asia/Kolkata') - interval '3 months')::int AS year
  FROM purchase_receipts WHERE kind = 'receipt' AND "supplierInvoiceNo" IS NOT NULL
), parts AS (
  SELECT id, key, year, row_number() OVER (PARTITION BY org, supplier, key, year ORDER BY date, id) AS part
  FROM keyed WHERE key NOT IN ('', 'NA', 'NIL', 'NONE', 'NOBILL', 'NOBILLNO', '0')
)
UPDATE purchase_receipts r SET "billKey" = p.key, "billYear" = p.year, "billPart" = p.part FROM parts p WHERE p.id = r.id;

-- CreateIndex
CREATE INDEX "purchase_receipts_organizationId_supplierId_billKey_idx" ON "purchase_receipts"("organizationId", "supplierId", "billKey");
