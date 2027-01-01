-- LAST-BUT-ONE RESORT. Takes the database step 20270106090000_gst_credit_states away again.
-- It stops by itself, and deletes nothing, once a purchase with GST was entered by the new version or a GSTR-2B file was read.
-- Never on live without the owner's yes and a fresh, verified backup. Usually it is not needed: the version before this release
-- runs with the new tables in place. Publish that version first, then run this, and then ALWAYS the rules step of that version
-- (scripts/apply-rls.mjs). Tried on a copy of live: docs/qa/MODULE_ACCEPTANCE_REPORTS/06-gst-3-credit-states.md.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE used boolean; entry text;
BEGIN
  FOREACH entry IN ARRAY ARRAY['gst_credits', 'gst_credit_entries', 'gst_statements', 'gst_statement_documents'] LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I)', entry) INTO used;
    IF used THEN RAISE EXCEPTION 'Something was entered in %. Nothing was deleted.', entry; END IF;
  END LOOP;
END $$;
DROP TABLE "gst_credit_entries", "gst_statement_documents", "gst_statements", "gst_credits";
DROP FUNCTION IF EXISTS gdf_gst_credit_entries_guard();
DROP TYPE "GstCreditStep", "GstDocumentKind", "GstAvailability";
DELETE FROM _prisma_migrations WHERE migration_name = '20270106090000_gst_credit_states';
COMMIT;
