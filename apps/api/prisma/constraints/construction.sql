-- Construction: material requests, site issues, work orders and RA bills, labour sheets, progress reports.
-- Idempotent (drop, then add); see core.sql.

ALTER TABLE material_request_lines DROP CONSTRAINT IF EXISTS material_request_lines_qty_chk;
ALTER TABLE material_request_lines ADD CONSTRAINT material_request_lines_qty_chk CHECK ("qtyMilli" > 0);
-- A fulfilment points at exactly the document its kind names.
ALTER TABLE material_request_fulfilments DROP CONSTRAINT IF EXISTS material_request_fulfilments_doc_chk;
ALTER TABLE material_request_fulfilments ADD CONSTRAINT material_request_fulfilments_doc_chk CHECK (
  (kind = 'purchase_order' AND "purchaseOrderId" IS NOT NULL AND "transferId" IS NULL)
  OR (kind = 'transfer' AND "transferId" IS NOT NULL AND "purchaseOrderId" IS NULL)
);
ALTER TABLE material_request_fulfilment_lines DROP CONSTRAINT IF EXISTS material_request_fulfilment_lines_qty_chk;
ALTER TABLE material_request_fulfilment_lines ADD CONSTRAINT material_request_fulfilment_lines_qty_chk CHECK ("qtyMilli" > 0);

ALTER TABLE site_issues DROP CONSTRAINT IF EXISTS site_issues_value_chk;
ALTER TABLE site_issues ADD CONSTRAINT site_issues_value_chk CHECK ("valueMinor" >= 0);
ALTER TABLE site_issues DROP CONSTRAINT IF EXISTS site_issues_reversal_chk;
ALTER TABLE site_issues ADD CONSTRAINT site_issues_reversal_chk CHECK ((status = 'reversed') = ("reversedAt" IS NOT NULL));
ALTER TABLE site_issue_lines DROP CONSTRAINT IF EXISTS site_issue_lines_chk;
ALTER TABLE site_issue_lines ADD CONSTRAINT site_issue_lines_chk CHECK ("qtyMilli" > 0 AND "unitCostMinor" >= 0 AND "valueMinor" >= 0);

ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_rates_chk;
ALTER TABLE contracts ADD CONSTRAINT contracts_rates_chk CHECK ("taxRate" BETWEEN 0 AND 10000 AND "retentionRate" BETWEEN 0 AND 2000 AND "valueMinor" > 0);
-- Running totals never go negative; payments never exceed what is payable, releases never exceed retention held,
-- and bills never exceed the work order value.
ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_totals_chk;
ALTER TABLE contracts ADD CONSTRAINT contracts_totals_chk CHECK (
  "billedMinor" >= 0 AND "tdsMinor" >= 0 AND "retentionHeldMinor" >= 0 AND "retentionReleasedMinor" >= 0
  AND "payableMinor" >= 0 AND "paidMinor" >= 0 AND "raSeq" >= 0
  AND "paidMinor" <= "payableMinor" AND "retentionReleasedMinor" <= "retentionHeldMinor" AND "billedMinor" <= "valueMinor"
);
ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_closed_chk;
ALTER TABLE contracts ADD CONSTRAINT contracts_closed_chk CHECK ((status = 'closed') = ("closedAt" IS NOT NULL));
ALTER TABLE contract_revisions DROP CONSTRAINT IF EXISTS contract_revisions_value_chk;
ALTER TABLE contract_revisions ADD CONSTRAINT contract_revisions_value_chk CHECK ("fromValueMinor" > 0 AND "toValueMinor" > 0);
ALTER TABLE contract_payments DROP CONSTRAINT IF EXISTS contract_payments_amount_chk;
ALTER TABLE contract_payments ADD CONSTRAINT contract_payments_amount_chk CHECK ("amountMinor" > 0 AND coalesce("tdsToDateMinor", 0) >= 0);
-- A payment (not a retention release) is a supplier payment document.
ALTER TABLE contract_payments DROP CONSTRAINT IF EXISTS contract_payments_doc_chk;
ALTER TABLE contract_payments ADD CONSTRAINT contract_payments_doc_chk CHECK (kind = 'retention_release' OR "paymentId" IS NOT NULL);

ALTER TABLE ra_bills DROP CONSTRAINT IF EXISTS ra_bills_money_chk;
ALTER TABLE ra_bills ADD CONSTRAINT ra_bills_money_chk CHECK (
  "workDoneMinor" > 0 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "taxMinor" = "cgstMinor" + "sgstMinor" + "igstMinor"
  AND "tdsRate" BETWEEN 0 AND 10000 AND "tdsBaseMinor" >= 0 AND "tdsMinor" >= 0 AND "retentionMinor" >= 0
  AND "netPayableMinor" = "workDoneMinor" + "taxMinor" - "retentionMinor" - "tdsMinor"
);
ALTER TABLE ra_bills DROP CONSTRAINT IF EXISTS ra_bills_reversal_chk;
ALTER TABLE ra_bills ADD CONSTRAINT ra_bills_reversal_chk CHECK ((status = 'reversed') = ("reversedAt" IS NOT NULL));
ALTER TABLE ra_bills DROP CONSTRAINT IF EXISTS ra_bills_period_chk;
ALTER TABLE ra_bills ADD CONSTRAINT ra_bills_period_chk CHECK ("periodTo" IS NULL OR "periodFrom" IS NULL OR "periodTo" >= "periodFrom");

ALTER TABLE labour_sheets DROP CONSTRAINT IF EXISTS labour_sheets_total_chk;
ALTER TABLE labour_sheets ADD CONSTRAINT labour_sheets_total_chk CHECK ("totalMinor" >= 0);
-- Wages booked payable name the labour contractor.
ALTER TABLE labour_sheets DROP CONSTRAINT IF EXISTS labour_sheets_payable_chk;
ALTER TABLE labour_sheets ADD CONSTRAINT labour_sheets_payable_chk CHECK (method <> 'payable' OR "supplierId" IS NOT NULL);
ALTER TABLE labour_sheets DROP CONSTRAINT IF EXISTS labour_sheets_reversal_chk;
ALTER TABLE labour_sheets ADD CONSTRAINT labour_sheets_reversal_chk CHECK ((status = 'reversed') = ("reversedAt" IS NOT NULL));
ALTER TABLE labour_sheet_lines DROP CONSTRAINT IF EXISTS labour_sheet_lines_chk;
ALTER TABLE labour_sheet_lines ADD CONSTRAINT labour_sheet_lines_chk CHECK ("headcount" > 0 AND "wageMinor" > 0 AND "amountMinor" = "headcount" * "wageMinor");

ALTER TABLE daily_progress_activities DROP CONSTRAINT IF EXISTS daily_progress_activities_percent_chk;
ALTER TABLE daily_progress_activities ADD CONSTRAINT daily_progress_activities_percent_chk CHECK ("percent" BETWEEN 0 AND 100);
