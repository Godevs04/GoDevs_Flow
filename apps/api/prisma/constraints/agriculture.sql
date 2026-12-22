-- Agriculture: plots, crop cycles, inputs, harvests, produce sales, equipment. Idempotent (drop, then add); see core.sql.

ALTER TABLE plots DROP CONSTRAINT IF EXISTS plots_area_chk;
ALTER TABLE plots ADD CONSTRAINT plots_area_chk CHECK ("areaMilliAcres" > 0);

ALTER TABLE crop_cycles DROP CONSTRAINT IF EXISTS crop_cycles_chk;
ALTER TABLE crop_cycles ADD CONSTRAINT crop_cycles_chk CHECK (
  "areaMilliAcres" > 0 AND coalesce("expectedYieldMilli", 0) >= 0
  AND ("expectedHarvestDate" IS NULL OR "expectedHarvestDate" >= "sowingDate")
);

ALTER TABLE input_applications DROP CONSTRAINT IF EXISTS input_applications_value_chk;
ALTER TABLE input_applications ADD CONSTRAINT input_applications_value_chk CHECK ("valueMinor" >= 0);
ALTER TABLE input_applications DROP CONSTRAINT IF EXISTS input_applications_reversal_chk;
ALTER TABLE input_applications ADD CONSTRAINT input_applications_reversal_chk CHECK ((status = 'reversed') = ("reversedAt" IS NOT NULL));
ALTER TABLE input_application_lines DROP CONSTRAINT IF EXISTS input_application_lines_chk;
ALTER TABLE input_application_lines ADD CONSTRAINT input_application_lines_chk CHECK ("qtyMilli" > 0 AND "unitCostMinor" >= 0 AND "valueMinor" >= 0);

ALTER TABLE harvests DROP CONSTRAINT IF EXISTS harvests_chk;
ALTER TABLE harvests ADD CONSTRAINT harvests_chk CHECK ("qtyMilli" >= 0 AND "valueMinor" >= 0);
ALTER TABLE harvests DROP CONSTRAINT IF EXISTS harvests_reversal_chk;
ALTER TABLE harvests ADD CONSTRAINT harvests_reversal_chk CHECK ((status = 'reversed') = ("reversedAt" IS NOT NULL));
ALTER TABLE harvest_lines DROP CONSTRAINT IF EXISTS harvest_lines_chk;
ALTER TABLE harvest_lines ADD CONSTRAINT harvest_lines_chk CHECK ("qtyMilli" > 0 AND "unitCostMinor" >= 0 AND "valueMinor" >= 0);

ALTER TABLE crop_sales DROP CONSTRAINT IF EXISTS crop_sales_chk;
ALTER TABLE crop_sales ADD CONSTRAINT crop_sales_chk CHECK ("qtyMilli" >= 0 AND "totalMinor" >= 0);

ALTER TABLE equipment DROP CONSTRAINT IF EXISTS equipment_cost_chk;
ALTER TABLE equipment ADD CONSTRAINT equipment_cost_chk CHECK (coalesce("costMinor", 0) >= 0);
