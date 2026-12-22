-- Service jobs, appointments and alterations: CHECK constraints. Idempotent (drop, then add): applied after
-- every migration by scripts/apply-rls.mjs.

-- Advance bookkeeping: what is applied, refunded or kept never exceeds what was received.
ALTER TABLE job_cards DROP CONSTRAINT IF EXISTS job_cards_advance_chk;
ALTER TABLE job_cards ADD CONSTRAINT job_cards_advance_chk CHECK (
  "advanceMinor" >= 0 AND "advanceAppliedMinor" >= 0 AND "advanceRefundedMinor" >= 0 AND "advanceKeptMinor" >= 0
  AND "advanceAppliedMinor" + "advanceRefundedMinor" + "advanceKeptMinor" <= "advanceMinor"
);
ALTER TABLE alterations DROP CONSTRAINT IF EXISTS alterations_advance_chk;
ALTER TABLE alterations ADD CONSTRAINT alterations_advance_chk CHECK (
  "chargeMinor" >= 0 AND "advanceMinor" >= 0 AND "advanceAppliedMinor" >= 0 AND "advanceRefundedMinor" >= 0 AND "advanceKeptMinor" >= 0
  AND "advanceAppliedMinor" + "advanceRefundedMinor" + "advanceKeptMinor" <= "advanceMinor"
);

ALTER TABLE job_cards DROP CONSTRAINT IF EXISTS job_cards_values_chk;
ALTER TABLE job_cards ADD CONSTRAINT job_cards_values_chk CHECK (
  "estimateMinor" >= 0 AND (("slaHours" IS NULL) OR "slaHours" > 0) AND ("odometerKm" IS NULL OR "odometerKm" >= 0)
  AND (complaints IS NULL OR jsonb_typeof(complaints) = 'array') AND (inspection IS NULL OR jsonb_typeof(inspection) = 'array')
);

-- A delivered job carries its invoice.
ALTER TABLE job_cards DROP CONSTRAINT IF EXISTS job_cards_delivered_chk;
ALTER TABLE job_cards ADD CONSTRAINT job_cards_delivered_chk CHECK (status <> 'delivered' OR "invoiceId" IS NOT NULL);

ALTER TABLE job_card_parts DROP CONSTRAINT IF EXISTS job_card_parts_values_chk;
ALTER TABLE job_card_parts ADD CONSTRAINT job_card_parts_values_chk CHECK ("qtyMilli" > 0 AND "unitPriceMinor" >= 0 AND "lineNo" >= 0);
ALTER TABLE job_card_labour DROP CONSTRAINT IF EXISTS job_card_labour_values_chk;
ALTER TABLE job_card_labour ADD CONSTRAINT job_card_labour_values_chk CHECK ("hoursMilli" > 0 AND "unitPriceMinor" >= 0 AND "lineNo" >= 0);

-- Shared child rows belong to exactly one holder: a job card or an alteration.
ALTER TABLE job_status_events DROP CONSTRAINT IF EXISTS job_status_events_holder_chk;
ALTER TABLE job_status_events ADD CONSTRAINT job_status_events_holder_chk CHECK (num_nonnulls("jobCardId", "alterationId") = 1);
ALTER TABLE job_advances DROP CONSTRAINT IF EXISTS job_advances_holder_chk;
ALTER TABLE job_advances ADD CONSTRAINT job_advances_holder_chk CHECK (num_nonnulls("jobCardId", "alterationId") = 1 AND "amountMinor" > 0);
ALTER TABLE job_advance_refunds DROP CONSTRAINT IF EXISTS job_advance_refunds_holder_chk;
ALTER TABLE job_advance_refunds ADD CONSTRAINT job_advance_refunds_holder_chk CHECK (num_nonnulls("jobCardId", "alterationId") = 1 AND "amountMinor" > 0);

ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_time_chk;
ALTER TABLE appointments ADD CONSTRAINT appointments_time_chk CHECK ("end" > start);
ALTER TABLE appointment_services DROP CONSTRAINT IF EXISTS appointment_services_values_chk;
ALTER TABLE appointment_services ADD CONSTRAINT appointment_services_values_chk CHECK (minutes >= 0 AND "priceMinor" >= 0 AND "lineNo" >= 0);

ALTER TABLE alteration_items DROP CONSTRAINT IF EXISTS alteration_items_values_chk;
ALTER TABLE alteration_items ADD CONSTRAINT alteration_items_values_chk CHECK ("chargeMinor" >= 0 AND "lineNo" >= 0);
