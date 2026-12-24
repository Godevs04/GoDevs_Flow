-- No change to the schema. 20261226090000 read a bill number with the letter rules of the system's own language setting.
-- On Linux these count some Indian vowel signs as letters, and billKey in packages/shared/src/billing/purchase.ts does
-- not, so an older bill numbered in such a script would not be recognised when it is entered again. This gives those
-- receipts the program's key, by rules that are the same on every system. All other receipts stay as they are.
WITH keyed AS (
  SELECT id, "organizationId" AS org, "supplierId" AS supplier, date, "billKey" AS old,
         regexp_replace(regexp_replace(regexp_replace(upper(normalize("supplierInvoiceNo", NFKC) COLLATE "und-x-icu"), '[^[:alnum:]]+', '-', 'g'), '(?<![0-9])-|-(?![0-9])', '', 'g'), '(^|[^0-9])0+(?=[0-9])', '\1', 'g') AS key,
         extract(year FROM (coalesce("supplierInvoiceDate", date) AT TIME ZONE 'Asia/Kolkata') - interval '3 months')::int AS year
  FROM purchase_receipts WHERE kind = 'receipt' AND "supplierInvoiceNo" IS NOT NULL
), named AS (
  SELECT id, org, supplier, date, old, year, CASE WHEN key NOT IN ('', 'NA', 'NIL', 'NONE', 'NOBILL', 'NOBILLNO', '0') THEN key END AS key FROM keyed
), wrong AS (
  SELECT * FROM named WHERE key IS DISTINCT FROM old
), parts AS (
  -- After the parts that a bill of this number already has.
  SELECT w.id, w.key, w.year, row_number() OVER (PARTITION BY w.org, w.supplier, w.key, w.year ORDER BY w.date, w.id)
         + coalesce((SELECT max(r."billPart") FROM purchase_receipts r WHERE r."organizationId" = w.org AND r."supplierId" = w.supplier
                       AND r."billKey" = w.key AND r."billYear" = w.year AND r.id NOT IN (SELECT id FROM wrong)), 0) AS part
  FROM wrong w
)
UPDATE purchase_receipts r
SET "billKey" = p.key, "billYear" = CASE WHEN p.key IS NOT NULL THEN p.year END, "billPart" = CASE WHEN p.key IS NOT NULL THEN p.part ELSE 1 END
FROM parts p WHERE p.id = r.id;
