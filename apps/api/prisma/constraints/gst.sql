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

-- Credit on purchases. The parts of each tax add up to the bill, so nothing can be claimed, given back or lost twice.
ALTER TABLE gst_credits DROP CONSTRAINT IF EXISTS gst_credits_chk;
ALTER TABLE gst_credits ADD CONSTRAINT gst_credits_chk CHECK (
  num_nonnulls("receiptId", "raBillId") = 1 AND length(gstin) = 15 AND
  "billCgstMinor" >= 0 AND "waitingCgstMinor" >= 0 AND "claimedCgstMinor" >= 0 AND "givenBackCgstMinor" >= 0 AND "lostCgstMinor" >= 0 AND "waitingCgstMinor" + "claimedCgstMinor" + "givenBackCgstMinor" + "lostCgstMinor" = "billCgstMinor" AND
  "billSgstMinor" >= 0 AND "waitingSgstMinor" >= 0 AND "claimedSgstMinor" >= 0 AND "givenBackSgstMinor" >= 0 AND "lostSgstMinor" >= 0 AND "waitingSgstMinor" + "claimedSgstMinor" + "givenBackSgstMinor" + "lostSgstMinor" = "billSgstMinor" AND
  "billIgstMinor" >= 0 AND "waitingIgstMinor" >= 0 AND "claimedIgstMinor" >= 0 AND "givenBackIgstMinor" >= 0 AND "lostIgstMinor" >= 0 AND "waitingIgstMinor" + "claimedIgstMinor" + "givenBackIgstMinor" + "lostIgstMinor" = "billIgstMinor" AND
  "billCessMinor" >= 0 AND "waitingCessMinor" >= 0 AND "claimedCessMinor" >= 0 AND "givenBackCessMinor" >= 0 AND "lostCessMinor" >= 0 AND "waitingCessMinor" + "claimedCessMinor" + "givenBackCessMinor" + "lostCessMinor" = "billCessMinor"
);
ALTER TABLE gst_credit_entries DROP CONSTRAINT IF EXISTS gst_credit_entries_chk;
ALTER TABLE gst_credit_entries ADD CONSTRAINT gst_credit_entries_chk CHECK (
  "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "cgstMinor" + "sgstMinor" + "igstMinor" + "cessMinor" > 0
  AND ("returnMonth" IS NULL OR "returnMonth" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$')
  -- What counts in a return names its month. What takes something back names what.
  AND (step NOT IN ('claim', 'unclaim', 'give_back', 'claim_again') OR "returnMonth" IS NOT NULL)
  AND (step NOT IN ('unclaim', 'claim_again') OR "followsId" IS NOT NULL)
);
CREATE OR REPLACE FUNCTION gdf_gst_credit_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A step of a GST credit cannot be changed' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER IF EXISTS gst_credit_entries_guard ON gst_credit_entries;
CREATE TRIGGER gst_credit_entries_guard BEFORE UPDATE ON gst_credit_entries FOR EACH ROW EXECUTE FUNCTION gdf_gst_credit_entries_guard();

ALTER TABLE gst_statements DROP CONSTRAINT IF EXISTS gst_statements_chk;
ALTER TABLE gst_statements ADD CONSTRAINT gst_statements_chk CHECK (length(gstin) = 15 AND month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' AND cardinality(files) > 0 AND "readCount" >= 0);
-- One valid statement for a GSTIN and month.
CREATE UNIQUE INDEX IF NOT EXISTS gst_statements_valid_uq ON gst_statements ("organizationId", gstin, month) WHERE "replacedAt" IS NULL;
