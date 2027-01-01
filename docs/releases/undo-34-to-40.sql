-- LAST-BUT-ONE RESORT. Takes the three database steps of requests 34 to 38 and 40 away again:
--   20270103090000_opening_balances, 20270103100000_opening_gst_credit and 20270104090000_gst_rules_and_registration
-- It stops by itself, and deletes nothing, once anything was entered: an old bill, a moved-in file, a changed GSTIN, a GST rule
-- of the team, or a bill made by the new version (it keeps the seller's GSTIN).
-- Never on live without the owner's yes and a fresh, verified backup. Usually it is not needed: the version before this release
-- runs on the new tables. Publish that version first, then run this, and then ALWAYS the rules step of that version
-- (scripts/apply-rls.mjs). Tried on a copy of live: docs/releases/GATE_REPORT_2027-01-01.md.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE used boolean; entry text[];
BEGIN
  FOREACH entry SLICE 1 IN ARRAY ARRAY[
    ['opening_setups', 'true'],
    ['migration_batches', 'true'],
    ['opening_bills', 'true'],
    ['gst_registrations', 'true'],
    ['gst_rules', '"proposedBy" <> ''Program'''],
    ['sales_invoices', '"sellerGstin" IS NOT NULL']
  ] LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE ', entry[1]) || entry[2] || ')' INTO used;
    IF used THEN RAISE EXCEPTION 'Something was entered in % (%). Nothing was deleted.', entry[1], entry[2]; END IF;
  END LOOP;
END $$;
ALTER TABLE "sales_invoices" DROP COLUMN "sellerGstin";
DROP TABLE "opening_bill_settlements", "opening_bills", "migration_rows", "migration_batches", "opening_setups", "gst_registrations", "gst_rules";
DROP FUNCTION IF EXISTS gdf_gst_rules_guard(), gdf_gst_registrations_guard();
DROP TYPE "OpeningBillKind", "MigrationRowResult", "MigrationState", "MigrationKind", "OpeningStatus";
DELETE FROM _prisma_migrations WHERE migration_name IN ('20270103090000_opening_balances', '20270103100000_opening_gst_credit', '20270104090000_gst_rules_and_registration');
COMMIT;
