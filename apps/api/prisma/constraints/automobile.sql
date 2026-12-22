-- Automobile workshop rules (see prisma/schema/automobile.prisma).

ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS vehicles_values_chk;
ALTER TABLE vehicles ADD CONSTRAINT vehicles_values_chk CHECK (
  "registrationNo" ~ '^[A-Z0-9]+$'
  AND "odometerKm" >= 0 AND coalesce("nextServiceKm", 0) >= 0
  AND (year IS NULL OR year BETWEEN 1950 AND 2100)
);

ALTER TABLE workshop_settings DROP CONSTRAINT IF EXISTS workshop_settings_ranges_chk;
ALTER TABLE workshop_settings ADD CONSTRAINT workshop_settings_ranges_chk CHECK (
  "serviceIntervalMonths" BETWEEN 1 AND 36 AND "serviceIntervalKm" BETWEEN 500 AND 100000
  AND "labourWarrantyMonths" BETWEEN 0 AND 36 AND "labourWarrantyKm" BETWEEN 0 AND 100000
  AND "labourRateMinor" >= 0
);
