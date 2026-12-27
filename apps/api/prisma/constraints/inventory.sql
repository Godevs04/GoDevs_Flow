-- Inventory rules (see prisma/schema/inventory.prisma).

-- One balance row per product × location × batch, untracked stock (batch NULL) included.
CREATE UNIQUE INDEX IF NOT EXISTS stock_balances_key_uq
  ON stock_balances ("organizationId", "productId", "warehouseId", "batchId") NULLS NOT DISTINCT;

-- Negative stock is a per-tenant policy for untracked stock only: a batch can never go below zero.
ALTER TABLE stock_balances DROP CONSTRAINT IF EXISTS stock_balances_batch_qty_chk;
ALTER TABLE stock_balances ADD CONSTRAINT stock_balances_batch_qty_chk CHECK ("batchId" IS NULL OR "qtyMilli" >= 0);

ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_qty_chk;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_qty_chk CHECK ("qtyMilli" <> 0 AND "unitCostMinor" >= 0);
-- Inbound movement types add stock, outbound ones remove it.
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_direction_chk;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_direction_chk CHECK (
  (type IN ('purchase', 'sale_return', 'transfer_in', 'production_receipt') AND "qtyMilli" > 0)
  OR (type IN ('sale', 'purchase_return', 'transfer_out', 'production_issue', 'service_consumption') AND "qtyMilli" < 0)
  OR type IN ('opening', 'adjustment', 'wastage', 'count')
);

ALTER TABLE batches DROP CONSTRAINT IF EXISTS batches_money_chk;
ALTER TABLE batches ADD CONSTRAINT batches_money_chk CHECK (coalesce("mrpMinor", 0) >= 0 AND coalesce("costMinor", 0) >= 0);
ALTER TABLE serials DROP CONSTRAINT IF EXISTS serials_money_chk;
ALTER TABLE serials ADD CONSTRAINT serials_money_chk CHECK (coalesce("costMinor", 0) >= 0);

ALTER TABLE stock_adjustment_lines DROP CONSTRAINT IF EXISTS stock_adjustment_lines_qty_chk;
ALTER TABLE stock_adjustment_lines ADD CONSTRAINT stock_adjustment_lines_qty_chk CHECK ("qtyMilli" <> 0 AND "unitCostMinor" >= 0);
ALTER TABLE stock_transfer_lines DROP CONSTRAINT IF EXISTS stock_transfer_lines_qty_chk;
ALTER TABLE stock_transfer_lines ADD CONSTRAINT stock_transfer_lines_qty_chk CHECK ("qtyMilli" > 0 AND "unitCostMinor" >= 0);
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_locations_chk;
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_locations_chk CHECK ("fromWarehouseId" <> "toWarehouseId");
ALTER TABLE stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_qty_chk;
ALTER TABLE stock_count_lines ADD CONSTRAINT stock_count_lines_qty_chk CHECK ("countedQtyMilli" IS NULL OR "countedQtyMilli" >= 0);

ALTER TABLE stock_reservations DROP CONSTRAINT IF EXISTS stock_reservations_qty_chk;
ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_qty_chk CHECK ("qtyMilli" > 0);
ALTER TABLE reserved_stock DROP CONSTRAINT IF EXISTS reserved_stock_qty_chk;
ALTER TABLE reserved_stock ADD CONSTRAINT reserved_stock_qty_chk CHECK ("qtyMilli" >= 0);

-- Quarantine: goods put aside stay in stock but cannot be sold until somebody decides.
ALTER TABLE stock_holds DROP CONSTRAINT IF EXISTS stock_holds_chk;
ALTER TABLE stock_holds ADD CONSTRAINT stock_holds_chk CHECK ("qtyMilli" > 0 AND (status = 'open') = ("decidedAt" IS NULL));
ALTER TABLE batches DROP CONSTRAINT IF EXISTS batches_status_chk;
ALTER TABLE batches ADD CONSTRAINT batches_status_chk CHECK (status = 'active' OR ("statusReason" IS NOT NULL AND "statusAt" IS NOT NULL));
ALTER TABLE stock_transfer_lines DROP CONSTRAINT IF EXISTS stock_transfer_lines_received_chk;
ALTER TABLE stock_transfer_lines ADD CONSTRAINT stock_transfer_lines_received_chk CHECK (
  coalesce("requestedQtyMilli", 1) > 0 AND coalesce("receivedQtyMilli", 0) >= 0 AND coalesce("damagedQtyMilli", 0) >= 0
  AND coalesce("receivedQtyMilli", 0) + coalesce("damagedQtyMilli", 0) <= "qtyMilli"
);
