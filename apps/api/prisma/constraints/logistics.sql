-- Logistics rules (see prisma/schema/logistics.prisma).

ALTER TABLE fleet_vehicles DROP CONSTRAINT IF EXISTS fleet_vehicles_values_chk;
ALTER TABLE fleet_vehicles ADD CONSTRAINT fleet_vehicles_values_chk CHECK (
  "registrationNo" ~ '^[A-Z0-9]+$' AND "capacityKg" >= 0 AND "odometerKm" >= 0
);

ALTER TABLE drivers DROP CONSTRAINT IF EXISTS drivers_values_chk;
ALTER TABLE drivers ADD CONSTRAINT drivers_values_chk CHECK ("bataPerDayMinor" >= 0);

ALTER TABLE shipments DROP CONSTRAINT IF EXISTS shipments_values_chk;
ALTER TABLE shipments ADD CONSTRAINT shipments_values_chk CHECK (
  packages >= 1 AND "weightGrams" >= 0 AND "chargedWeightGrams" >= 0
  AND "declaredValueMinor" >= 0 AND "freightMinor" > 0 AND "otherChargesMinor" >= 0
  AND coalesce("podPackagesReceived", 0) >= 0
);
-- A delivered shipment has its proof of delivery; an invoiced one names its invoice number; one on a trip names it.
ALTER TABLE shipments DROP CONSTRAINT IF EXISTS shipments_state_chk;
ALTER TABLE shipments ADD CONSTRAINT shipments_state_chk CHECK (
  (status <> 'delivered' OR ("podReceiverName" IS NOT NULL AND "podAt" IS NOT NULL))
  AND (("invoiceId" IS NULL) = ("invoiceNumber" IS NULL))
  AND ("tripId" IS NULL OR "tripNumber" IS NOT NULL)
  AND (status <> 'cancelled' OR "invoiceId" IS NULL)
);

ALTER TABLE trips DROP CONSTRAINT IF EXISTS trips_values_chk;
ALTER TABLE trips ADD CONSTRAINT trips_values_chk CHECK (
  coalesce("startOdometerKm", 0) >= 0
  AND ("endOdometerKm" IS NULL OR "endOdometerKm" >= coalesce("startOdometerKm", 0))
  AND coalesce("bataDays", 0) >= 0 AND coalesce("bataRatePerDayMinor", 0) >= 0 AND coalesce("bataAmountMinor", 0) >= 0
  AND (status IN ('planned', 'cancelled') OR "startedAt" IS NOT NULL)
  AND (status <> 'completed' OR ("completedAt" IS NOT NULL AND "endOdometerKm" IS NOT NULL))
);

ALTER TABLE trip_expenses DROP CONSTRAINT IF EXISTS trip_expenses_amount_chk;
ALTER TABLE trip_expenses ADD CONSTRAINT trip_expenses_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE logistics_settings DROP CONSTRAINT IF EXISTS logistics_settings_values_chk;
ALTER TABLE logistics_settings ADD CONSTRAINT logistics_settings_values_chk CHECK (
  "freightTaxRate" BETWEEN 0 AND 10000 AND sac ~ '^[0-9]{4,8}$'
  AND (NOT "reverseCharge" OR coalesce("invoiceNote", '') <> '')
);
