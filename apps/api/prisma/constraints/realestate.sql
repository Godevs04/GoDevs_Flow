-- Real-estate pack: CHECK constraints and the partial unique index Prisma cannot express. Idempotent.

ALTER TABLE re_projects DROP CONSTRAINT IF EXISTS re_projects_gst_chk;
ALTER TABLE re_projects ADD CONSTRAINT re_projects_gst_chk CHECK (
  "gstRate" BETWEEN 0 AND 10000 AND ("gstMode" = 'exempt' OR "gstRate" > 0) AND "defaultBookingAmountMinor" >= 0
);

ALTER TABLE re_project_milestones DROP CONSTRAINT IF EXISTS re_project_milestones_share_chk;
ALTER TABLE re_project_milestones ADD CONSTRAINT re_project_milestones_share_chk CHECK ("shareRate" > 0 AND "shareRate" <= 10000);

-- A held unit always says until when; only a held unit carries hold details.
ALTER TABLE re_units DROP CONSTRAINT IF EXISTS re_units_state_chk;
ALTER TABLE re_units ADD CONSTRAINT re_units_state_chk CHECK (
  "basePriceMinor" >= 0
  AND (status = 'hold') = ("holdUntil" IS NOT NULL)
  AND (status = 'hold' OR "holdLeadId" IS NULL)
);

ALTER TABLE re_channel_partners DROP CONSTRAINT IF EXISTS re_channel_partners_rate_chk;
ALTER TABLE re_channel_partners ADD CONSTRAINT re_channel_partners_rate_chk CHECK ("rate" BETWEEN 0 AND 10000);

ALTER TABLE re_leads DROP CONSTRAINT IF EXISTS re_leads_budget_chk;
ALTER TABLE re_leads ADD CONSTRAINT re_leads_budget_chk CHECK ("budgetMinor" IS NULL OR "budgetMinor" >= 0);

ALTER TABLE re_bookings DROP CONSTRAINT IF EXISTS re_bookings_money_chk;
ALTER TABLE re_bookings ADD CONSTRAINT re_bookings_money_chk CHECK (
  "basePriceMinor" >= 0 AND "discountMinor" >= 0 AND "agreementValueMinor" >= 0
  AND "bookingAmountMinor" >= 0 AND "bookingAmountMinor" <= "agreementValueMinor"
  AND live = (status <> 'cancelled')
);

ALTER TABLE re_schedule_rows DROP CONSTRAINT IF EXISTS re_schedule_rows_amount_chk;
ALTER TABLE re_schedule_rows ADD CONSTRAINT re_schedule_rows_amount_chk CHECK ("amountMinor" >= 0 AND "shareRate" BETWEEN 0 AND 10000);

ALTER TABLE re_interest_details DROP CONSTRAINT IF EXISTS re_interest_details_amount_chk;
ALTER TABLE re_interest_details ADD CONSTRAINT re_interest_details_amount_chk CHECK ("interestMinor" >= 0 AND days >= 0);

-- Commission: paid never above approved, approved never above the entitlement.
ALTER TABLE re_commissions DROP CONSTRAINT IF EXISTS re_commissions_money_chk;
ALTER TABLE re_commissions ADD CONSTRAINT re_commissions_money_chk CHECK (
  "rate" BETWEEN 0 AND 10000 AND "amountMinor" >= 0 AND "tdsMinor" >= 0
  AND "paidMinor" >= 0 AND "paidMinor" <= "approvedMinor" AND "approvedMinor" <= "amountMinor"
);

ALTER TABLE re_commission_payouts DROP CONSTRAINT IF EXISTS re_commission_payouts_money_chk;
ALTER TABLE re_commission_payouts ADD CONSTRAINT re_commission_payouts_money_chk CHECK (
  "grossMinor" > 0 AND "tdsMinor" >= 0 AND "netMinor" >= 0 AND "netMinor" + "tdsMinor" = "grossMinor"
);

-- At most one live booking per unit, whatever happens concurrently.
CREATE UNIQUE INDEX IF NOT EXISTS re_bookings_live_unit_key ON re_bookings ("organizationId", "unitId") WHERE live;
