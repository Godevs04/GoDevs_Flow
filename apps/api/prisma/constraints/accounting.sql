-- Accounting rules (see prisma/schema/accounting.prisma).

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_code_chk;
ALTER TABLE accounts ADD CONSTRAINT accounts_code_chk CHECK (code ~ '^[0-9]{4,6}$');

-- Each line is a debit or a credit: exactly one positive amount, never negative.
ALTER TABLE journal_lines DROP CONSTRAINT IF EXISTS journal_lines_amount_chk;
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_amount_chk CHECK (
  "debitMinor" >= 0 AND "creditMinor" >= 0 AND ("debitMinor" > 0) <> ("creditMinor" > 0)
);
ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_chk;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_chk CHECK (
  "totalMinor" > 0 AND (kind <> 'reversal' OR "reversalOf" IS NOT NULL) AND "reversedBy" IS DISTINCT FROM id
);

-- Every entry balances (debits = credits = totalMinor), checked at commit, once per changed line.
CREATE OR REPLACE FUNCTION public.gdf_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e uuid; dr numeric; cr numeric; total bigint;
BEGIN
  e := CASE WHEN TG_OP = 'DELETE' THEN OLD."entryId" ELSE NEW."entryId" END;
  SELECT coalesce(sum("debitMinor"), 0), coalesce(sum("creditMinor"), 0) INTO dr, cr FROM journal_lines WHERE "entryId" = e;
  SELECT "totalMinor" INTO total FROM journal_entries WHERE id = e;
  IF dr <> cr OR (total IS NOT NULL AND dr <> total) THEN
    RAISE EXCEPTION 'Journal entry % does not balance (debit %, credit %, total %)', e, dr, cr, total USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS journal_lines_balanced ON journal_lines;
CREATE CONSTRAINT TRIGGER journal_lines_balanced AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.gdf_journal_balanced();

ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_amount_chk;
ALTER TABLE expenses ADD CONSTRAINT expenses_amount_chk CHECK ("amountMinor" > 0 AND "taxMinor" >= 0 AND "taxMinor" < "amountMinor");

-- A year is closed at most once at a time (it can be reopened and closed again).
CREATE UNIQUE INDEX IF NOT EXISTS year_closes_closed_uq ON year_closes ("organizationId", start) WHERE status = 'closed';
ALTER TABLE year_closes DROP CONSTRAINT IF EXISTS year_closes_dates_chk;
ALTER TABLE year_closes ADD CONSTRAINT year_closes_dates_chk CHECK (start < "end");

ALTER TABLE bank_statement_lines DROP CONSTRAINT IF EXISTS bank_statement_lines_chk;
ALTER TABLE bank_statement_lines ADD CONSTRAINT bank_statement_lines_chk CHECK (
  "amountMinor" <> 0 AND (status <> 'matched' OR "journalId" IS NOT NULL) AND (status = 'matched' OR "journalId" IS NULL)
);

ALTER TABLE fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_money_chk;
ALTER TABLE fixed_assets ADD CONSTRAINT fixed_assets_money_chk CHECK (
  "costMinor" > 0 AND "salvageMinor" >= 0 AND "salvageMinor" < "costMinor"
  AND "accumulatedMinor" BETWEEN 0 AND "costMinor" - "salvageMinor"
  AND coalesce("disposalProceedsMinor", 0) >= 0
);
ALTER TABLE fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_method_chk;
ALTER TABLE fixed_assets ADD CONSTRAINT fixed_assets_method_chk CHECK (
  (method = 'slm' AND "usefulLifeMonths" > 0) OR (method = 'wdv' AND "wdvRateBps" BETWEEN 1 AND 10000)
);
ALTER TABLE fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_status_chk;
ALTER TABLE fixed_assets ADD CONSTRAINT fixed_assets_status_chk CHECK (
  ("depreciatedThrough" IS NULL OR "depreciatedThrough" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
  AND (status = 'active' OR "disposalDate" IS NOT NULL)
);

ALTER TABLE depreciation_runs DROP CONSTRAINT IF EXISTS depreciation_runs_chk;
ALTER TABLE depreciation_runs ADD CONSTRAINT depreciation_runs_chk CHECK ("totalMinor" >= 0 AND month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE depreciation_lines DROP CONSTRAINT IF EXISTS depreciation_lines_chk;
ALTER TABLE depreciation_lines ADD CONSTRAINT depreciation_lines_chk CHECK ("amountMinor" >= 0 AND "bookValueAfterMinor" >= 0);
