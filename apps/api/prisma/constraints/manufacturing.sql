-- Manufacturing CHECK constraints. Idempotent (drop, then add): applied after every migration by scripts/apply-rls.mjs.

ALTER TABLE boms DROP CONSTRAINT IF EXISTS boms_values_chk;
ALTER TABLE boms ADD CONSTRAINT boms_values_chk CHECK ("outputQtyMilli" > 0 AND "overheadMinor" >= 0 AND version >= 1);

ALTER TABLE bom_components DROP CONSTRAINT IF EXISTS bom_components_values_chk;
ALTER TABLE bom_components ADD CONSTRAINT bom_components_values_chk CHECK ("qtyMilli" > 0 AND "scrapRate" BETWEEN 0 AND 10000 AND "lineNo" >= 0);

ALTER TABLE bom_operations DROP CONSTRAINT IF EXISTS bom_operations_values_chk;
ALTER TABLE bom_operations ADD CONSTRAINT bom_operations_values_chk CHECK (minutes >= 0 AND "costMinor" >= 0 AND "lineNo" >= 0);

-- One active BOM per product (saving a new version archives the previous one).
CREATE UNIQUE INDEX IF NOT EXISTS boms_one_active_per_product ON boms ("organizationId", "productId") WHERE status = 'active';

ALTER TABLE work_orders DROP CONSTRAINT IF EXISTS work_orders_qty_chk;
ALTER TABLE work_orders ADD CONSTRAINT work_orders_qty_chk CHECK (
  "plannedQtyMilli" > 0 AND "producedQtyMilli" >= 0 AND "rejectedQtyMilli" >= 0
);

-- WIP never goes negative: what is absorbed into output never exceeds the material issued.
ALTER TABLE work_orders DROP CONSTRAINT IF EXISTS work_orders_cost_chk;
ALTER TABLE work_orders ADD CONSTRAINT work_orders_cost_chk CHECK (
  "materialCostMinor" >= 0 AND "conversionCostMinor" >= 0 AND "absorbedCostMinor" BETWEEN 0 AND "materialCostMinor"
);

ALTER TABLE work_order_materials DROP CONSTRAINT IF EXISTS work_order_materials_values_chk;
ALTER TABLE work_order_materials ADD CONSTRAINT work_order_materials_values_chk CHECK (
  "requiredQtyMilli" >= 0 AND "issuedQtyMilli" >= 0 AND "costMinor" >= 0 AND "lineNo" >= 0
);

ALTER TABLE work_order_qc DROP CONSTRAINT IF EXISTS work_order_qc_values_chk;
ALTER TABLE work_order_qc ADD CONSTRAINT work_order_qc_values_chk CHECK ("passedQtyMilli" >= 0 AND "rejectedQtyMilli" >= 0);
