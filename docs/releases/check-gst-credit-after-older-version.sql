-- Only reads. Needed only if the version before "GST on purchases as credit in states" ran again after this one had been in use.
-- That version does not know waiting GST: it takes a return or a cancelled purchase from the input tax accounts and leaves the
-- credit as it was, and it counts GST of a new purchase as credit at once. This list names what a person has to look at.
-- Run it as the owner of the tables: psql "$DATABASE_MIGRATE_URL" -f docs/releases/check-gst-credit-after-older-version.sql
WITH step AS (
  SELECT finished_at FROM _prisma_migrations WHERE migration_name = '20270106090000_gst_credit_states'
), open_credit AS (
  SELECT c.*, "waitingCgstMinor" + "waitingSgstMinor" + "waitingIgstMinor" + "waitingCessMinor" + "claimedCgstMinor" + "claimedSgstMinor" + "claimedIgstMinor" + "claimedCessMinor"
    + "givenBackCgstMinor" + "givenBackSgstMinor" + "givenBackIgstMinor" + "givenBackCessMinor" + "lostCgstMinor" + "lostSgstMinor" + "lostIgstMinor" + "lostCessMinor" AS left_minor
  FROM gst_credits c
)
SELECT 'cancelled purchase, its credit is still open' AS what, r."organizationId", r.number, c.left_minor AS gst_minor, r."voidedAt" AS at
  FROM purchase_receipts r JOIN open_credit c ON c."organizationId" = r."organizationId" AND c."receiptId" = r.id WHERE r.status = 'void' AND c.left_minor > 0
UNION ALL
SELECT 'return that did not lower the credit', b."organizationId", b.number, b."taxMinor", b."createdAt"
  FROM purchase_receipts b JOIN gst_credits c ON c."organizationId" = b."organizationId" AND c."receiptId" = b."originalReceiptId"
  WHERE b.kind = 'return' AND b.status <> 'void' AND b."taxMinor" > 0
    AND NOT EXISTS (SELECT 1 FROM gst_credit_entries e WHERE e."organizationId" = b."organizationId" AND e."creditId" = c.id AND e.step = 'supplier_return' AND e.reason = 'Returned with ' || b.number)
UNION ALL
SELECT 'reversed contractor bill, its credit is still open', b."organizationId", b.number, c.left_minor, b."updatedAt"
  FROM ra_bills b JOIN open_credit c ON c."organizationId" = b."organizationId" AND c."raBillId" = b.id WHERE b.status = 'reversed' AND c.left_minor > 0
UNION ALL
SELECT 'purchase whose GST counted as credit at once', r."organizationId", r.number, r."taxMinor", r."createdAt"
  FROM purchase_receipts r CROSS JOIN step WHERE r.kind = 'receipt' AND r.status <> 'void' AND r."taxUse" = 'credit' AND r."taxMinor" > 0 AND r."createdAt" > step.finished_at
    AND NOT EXISTS (SELECT 1 FROM gst_credits c WHERE c."organizationId" = r."organizationId" AND c."receiptId" = r.id)
ORDER BY 2, 5;
