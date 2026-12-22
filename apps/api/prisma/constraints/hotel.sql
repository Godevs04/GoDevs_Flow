-- Hotel pack: rules Prisma cannot express. Idempotent (drop, then add); applied with prisma/rls.sql by
-- scripts/apply-rls.mjs after every migration. Name constraints <table>_<rule>_chk.

-- Business dates are 'YYYY-MM-DD' text (they sort like dates).
ALTER TABLE hotel_reservations DROP CONSTRAINT IF EXISTS hotel_reservations_dates_chk;
ALTER TABLE hotel_reservations ADD CONSTRAINT hotel_reservations_dates_chk CHECK (
  "checkIn" ~ '^\d{4}-\d{2}-\d{2}$' AND "checkOut" ~ '^\d{4}-\d{2}-\d{2}$' AND "checkOut" > "checkIn" AND nights >= 0
);
ALTER TABLE hotel_reservations DROP CONSTRAINT IF EXISTS hotel_reservations_amounts_chk;
ALTER TABLE hotel_reservations ADD CONSTRAINT hotel_reservations_amounts_chk CHECK (
  "rateMinor" >= 0 AND "extraBedRateMinor" >= 0 AND adults >= 0 AND children >= 0 AND "extraBeds" >= 0
  AND "depositMinor" >= 0 AND "depositAppliedMinor" >= 0 AND "refundedMinor" >= 0
  -- an advance is never applied or refunded beyond what was collected
  AND "depositAppliedMinor" + "refundedMinor" <= "depositMinor"
);
-- In house means a room; checked in/out means an ID proof was recorded.
ALTER TABLE hotel_reservations DROP CONSTRAINT IF EXISTS hotel_reservations_state_chk;
ALTER TABLE hotel_reservations ADD CONSTRAINT hotel_reservations_state_chk CHECK (
  (status <> 'checked_in' OR ("roomId" IS NOT NULL AND "checkedInAt" IS NOT NULL))
  AND (status <> 'checked_out' OR "checkedOutAt" IS NOT NULL)
);

ALTER TABLE hotel_room_types DROP CONSTRAINT IF EXISTS hotel_room_types_amounts_chk;
ALTER TABLE hotel_room_types ADD CONSTRAINT hotel_room_types_amounts_chk CHECK (
  "rateMinor" > 0 AND "extraBedRateMinor" >= 0 AND "maxOccupancy" >= 1 AND "maxExtraBeds" >= 0
);

-- A room is occupied exactly when it points at the stay in it.
ALTER TABLE hotel_rooms DROP CONSTRAINT IF EXISTS hotel_rooms_occupied_chk;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_occupied_chk CHECK ((status = 'occupied') = ("currentReservationId" IS NOT NULL));

ALTER TABLE hotel_room_nights DROP CONSTRAINT IF EXISTS hotel_room_nights_night_chk;
ALTER TABLE hotel_room_nights ADD CONSTRAINT hotel_room_nights_night_chk CHECK (night ~ '^\d{4}-\d{2}-\d{2}$');

-- The per-type counter never goes negative (capacity is enforced by the conditional increment).
ALTER TABLE hotel_room_type_nights DROP CONSTRAINT IF EXISTS hotel_room_type_nights_held_chk;
ALTER TABLE hotel_room_type_nights ADD CONSTRAINT hotel_room_type_nights_held_chk CHECK (held >= 0 AND night ~ '^\d{4}-\d{2}-\d{2}$');

ALTER TABLE hotel_charges DROP CONSTRAINT IF EXISTS hotel_charges_amounts_chk;
ALTER TABLE hotel_charges ADD CONSTRAINT hotel_charges_amounts_chk CHECK (
  "qtyMilli" > 0 AND "unitPriceMinor" >= 0 AND "amountMinor" >= 0
  AND (night IS NULL OR night ~ '^\d{4}-\d{2}-\d{2}$')
  AND (kind NOT IN ('room', 'extra_bed') OR night IS NOT NULL)
  AND (("voidedAt" IS NULL) = ("voidReason" IS NULL))
);
-- A folio gets each room night once (voided or not: a voided night is not re-posted by the audit).
CREATE UNIQUE INDEX IF NOT EXISTS hotel_charges_room_night_key
  ON hotel_charges ("organizationId", "reservationId", night) WHERE kind = 'room';

ALTER TABLE hotel_deposits DROP CONSTRAINT IF EXISTS hotel_deposits_amount_chk;
ALTER TABLE hotel_deposits ADD CONSTRAINT hotel_deposits_amount_chk CHECK ("amountMinor" > 0);
ALTER TABLE hotel_refunds DROP CONSTRAINT IF EXISTS hotel_refunds_amount_chk;
ALTER TABLE hotel_refunds ADD CONSTRAINT hotel_refunds_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE hotel_gst_slabs DROP CONSTRAINT IF EXISTS hotel_gst_slabs_chk;
ALTER TABLE hotel_gst_slabs ADD CONSTRAINT hotel_gst_slabs_chk CHECK (
  "taxRate" BETWEEN 0 AND 10000 AND ("upToMinor" IS NULL OR "upToMinor" > 0) AND "lineNo" >= 0
);

ALTER TABLE hotel_room_inventory_nights DROP CONSTRAINT IF EXISTS hotel_room_inventory_nights_chk;
ALTER TABLE hotel_room_inventory_nights ADD CONSTRAINT hotel_room_inventory_nights_chk CHECK (
  rooms >= 0 AND "outOfOrder" BETWEEN 0 AND rooms AND night ~ '^\d{4}-\d{2}-\d{2}$'
);
ALTER TABLE hotel_room_inventory_types DROP CONSTRAINT IF EXISTS hotel_room_inventory_types_chk;
ALTER TABLE hotel_room_inventory_types ADD CONSTRAINT hotel_room_inventory_types_chk CHECK (rooms >= 0 AND "outOfOrder" BETWEEN 0 AND rooms);
