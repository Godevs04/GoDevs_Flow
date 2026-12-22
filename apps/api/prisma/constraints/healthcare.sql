-- Clinic (healthcare pack) CHECK constraints. Idempotent: applied after every migration by scripts/apply-rls.mjs.

ALTER TABLE clinic_settings DROP CONSTRAINT IF EXISTS clinic_settings_ranges_chk;
ALTER TABLE clinic_settings ADD CONSTRAINT clinic_settings_ranges_chk CHECK (
  "consultationTaxRate" BETWEEN 0 AND 10000 AND "consultationSac" ~ '^\d{4,8}$' AND "defaultSlotMinutes" BETWEEN 5 AND 120
);

ALTER TABLE doctors DROP CONSTRAINT IF EXISTS doctors_fees_chk;
ALTER TABLE doctors ADD CONSTRAINT doctors_fees_chk CHECK (
  "consultationFeeMinor" >= 0 AND ("followUpFeeMinor" IS NULL OR "followUpFeeMinor" >= 0)
  AND "followUpDays" BETWEEN 0 AND 60 AND "slotMinutes" BETWEEN 5 AND 120
);

ALTER TABLE doctor_sessions DROP CONSTRAINT IF EXISTS doctor_sessions_time_chk;
ALTER TABLE doctor_sessions ADD CONSTRAINT doctor_sessions_time_chk CHECK (
  weekday BETWEEN 0 AND 6 AND start ~ '^([01]\d|2[0-3]):[0-5]\d$' AND "end" ~ '^([01]\d|2[0-3]):[0-5]\d$' AND start < "end"
);

ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_counts_chk;
ALTER TABLE patients ADD CONSTRAINT patients_counts_chk CHECK ("visitCount" >= 0);

ALTER TABLE clinic_visits DROP CONSTRAINT IF EXISTS clinic_visits_state_chk;
ALTER TABLE clinic_visits ADD CONSTRAINT clinic_visits_state_chk CHECK (
  ("feeMinor" IS NULL OR "feeMinor" >= 0)
  AND (token IS NULL OR token > 0)
  AND (start IS NULL OR "end" IS NULL OR start < "end")
  -- an appointment holds a timed slot; a walk-in has none
  AND (kind <> 'appointment' OR (start IS NOT NULL AND "end" IS NOT NULL))
  AND (kind <> 'walk_in' OR "slotKey" IS NULL)
  -- a released slot (no-show, cancellation) is free for someone else
  AND ("slotKey" IS NULL OR status NOT IN ('no_show', 'cancelled'))
  AND ("invoiceId" IS NULL OR "invoiceNumber" IS NOT NULL)
);

ALTER TABLE clinic_visit_orders DROP CONSTRAINT IF EXISTS clinic_visit_orders_qty_chk;
ALTER TABLE clinic_visit_orders ADD CONSTRAINT clinic_visit_orders_qty_chk CHECK ("qtyMilli" > 0);

ALTER TABLE consultation_records DROP CONSTRAINT IF EXISTS consultation_records_vitals_chk;
ALTER TABLE consultation_records ADD CONSTRAINT consultation_records_vitals_chk CHECK (
  ("bpSystolic" IS NULL OR "bpSystolic" BETWEEN 40 AND 300)
  AND ("bpDiastolic" IS NULL OR "bpDiastolic" BETWEEN 20 AND 200)
  AND (pulse IS NULL OR pulse BETWEEN 20 AND 250)
  AND ("respRate" IS NULL OR "respRate" BETWEEN 4 AND 80)
  AND (spo2 IS NULL OR spo2 BETWEEN 50 AND 100)
  AND ("tempDeciC" IS NULL OR "tempDeciC" BETWEEN 300 AND 450)
  AND ("weightGrams" IS NULL OR "weightGrams" BETWEEN 300 AND 400000)
  AND ("heightCm" IS NULL OR "heightCm" BETWEEN 30 AND 250)
);
ALTER TABLE consultation_records DROP CONSTRAINT IF EXISTS consultation_records_final_chk;
ALTER TABLE consultation_records ADD CONSTRAINT consultation_records_final_chk CHECK (status <> 'final' OR "finalisedAt" IS NOT NULL);
