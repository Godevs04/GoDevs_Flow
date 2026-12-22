-- Restaurant CHECK constraints. Idempotent (drop, then add): applied after every migration by scripts/apply-rls.mjs.

ALTER TABLE floors DROP CONSTRAINT IF EXISTS floors_sort_chk;
ALTER TABLE floors ADD CONSTRAINT floors_sort_chk CHECK (sort >= 0 AND length(btrim(name)) > 0);

ALTER TABLE dining_tables DROP CONSTRAINT IF EXISTS dining_tables_layout_chk;
ALTER TABLE dining_tables ADD CONSTRAINT dining_tables_layout_chk CHECK (seats BETWEEN 1 AND 100 AND x >= 0 AND y >= 0);

-- An occupied table points at its order; a free one does not.
ALTER TABLE dining_tables DROP CONSTRAINT IF EXISTS dining_tables_current_order_chk;
ALTER TABLE dining_tables ADD CONSTRAINT dining_tables_current_order_chk CHECK (status <> 'free' OR "currentOrderId" IS NULL);

ALTER TABLE restaurant_orders DROP CONSTRAINT IF EXISTS restaurant_orders_values_chk;
ALTER TABLE restaurant_orders ADD CONSTRAINT restaurant_orders_values_chk CHECK (
  (covers IS NULL OR covers >= 0) AND (token IS NULL OR token > 0)
  AND (type <> 'dine_in' OR "tableId" IS NOT NULL)
);

-- Closed orders carry their closing time; open ones do not.
ALTER TABLE restaurant_orders DROP CONSTRAINT IF EXISTS restaurant_orders_closed_chk;
ALTER TABLE restaurant_orders ADD CONSTRAINT restaurant_orders_closed_chk CHECK ((status = 'open') = ("closedAt" IS NULL));

ALTER TABLE restaurant_order_items DROP CONSTRAINT IF EXISTS restaurant_order_items_values_chk;
ALTER TABLE restaurant_order_items ADD CONSTRAINT restaurant_order_items_values_chk CHECK (
  "qtyMilli" > 0 AND "unitPriceMinor" >= 0 AND "lineNo" >= 0 AND jsonb_typeof(modifiers) = 'array'
);

-- An item that reached the kitchen has a KOT number; a cancelled item is never billed.
ALTER TABLE restaurant_order_items DROP CONSTRAINT IF EXISTS restaurant_order_items_state_chk;
ALTER TABLE restaurant_order_items ADD CONSTRAINT restaurant_order_items_state_chk CHECK (
  (status <> 'new' OR ("kotNo" IS NULL AND "billedInvoiceId" IS NULL))
  AND (status <> 'cancelled' OR "billedInvoiceId" IS NULL)
);

ALTER TABLE table_reservations DROP CONSTRAINT IF EXISTS table_reservations_covers_chk;
ALTER TABLE table_reservations ADD CONSTRAINT table_reservations_covers_chk CHECK (covers IS NULL OR covers > 0);
