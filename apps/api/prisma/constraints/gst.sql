-- GST rules and registrations (see prisma/schema/gst.prisma).

ALTER TABLE gst_rules DROP CONSTRAINT IF EXISTS gst_rules_chk;
ALTER TABLE gst_rules ADD CONSTRAINT gst_rules_chk CHECK (
  key IN ('rates', 'by_price', 'hotel_rooms', 'usual', 'beauty')
  AND ("approvedAt" IS NULL) = ("approvedBy" IS NULL)
  AND ("approvedAt" IS NULL OR length(btrim(coalesce(instrument, ''))) >= 5)
  AND ("withdrawnAt" IS NULL OR "approvedAt" IS NOT NULL)
);
-- One rule for a day.
CREATE UNIQUE INDEX IF NOT EXISTS gst_rules_day_uq ON gst_rules (key, "from") WHERE "approvedAt" IS NOT NULL AND "withdrawnAt" IS NULL;

-- An approved rule stays as it was approved. It can only be taken back, and only before its first day in India.
CREATE OR REPLACE FUNCTION gdf_gst_rules_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."approvedAt" IS NULL THEN RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'UPDATE' AND OLD."withdrawnAt" IS NULL AND NEW."withdrawnAt" IS NOT NULL AND OLD."from" > (now() AT TIME ZONE 'Asia/Kolkata')::date
     AND to_jsonb(NEW) - 'withdrawnAt' - 'withdrawnBy' = to_jsonb(OLD) - 'withdrawnAt' - 'withdrawnBy' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'An approved GST rule cannot be changed' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER IF EXISTS gst_rules_guard ON gst_rules;
CREATE TRIGGER gst_rules_guard BEFORE UPDATE OR DELETE ON gst_rules FOR EACH ROW EXECUTE FUNCTION gdf_gst_rules_guard();

ALTER TABLE gst_registrations DROP CONSTRAINT IF EXISTS gst_registrations_chk;
ALTER TABLE gst_registrations ADD CONSTRAINT gst_registrations_chk CHECK (
  "from" IS NULL OR until IS NULL OR "from" <= until
);
-- One registration at a time for the business, and for each branch.
CREATE UNIQUE INDEX IF NOT EXISTS gst_registrations_open_uq ON gst_registrations ("organizationId", coalesce("branchId", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE until IS NULL AND "correctedAt" IS NULL;

-- History is not rewritten: a line gets its last day, or is marked as a mistake. Nothing else.
CREATE OR REPLACE FUNCTION gdf_gst_registrations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'until' - 'correctedAt' = to_jsonb(OLD) - 'until' - 'correctedAt' AND (OLD.until IS NULL OR NEW.until = OLD.until) AND (OLD."correctedAt" IS NULL OR NEW."correctedAt" = OLD."correctedAt") THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'The history of a GSTIN cannot be changed' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER IF EXISTS gst_registrations_guard ON gst_registrations;
CREATE TRIGGER gst_registrations_guard BEFORE UPDATE ON gst_registrations FOR EACH ROW EXECUTE FUNCTION gdf_gst_registrations_guard();
