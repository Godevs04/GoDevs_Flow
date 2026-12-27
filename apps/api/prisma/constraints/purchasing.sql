-- Purchasing rules (see prisma/schema/purchasing.prisma).

ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_money_chk;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_money_chk CHECK (
  "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "taxableMinor" >= 0 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0
  AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0
);
ALTER TABLE purchase_order_lines DROP CONSTRAINT IF EXISTS purchase_order_lines_chk;
ALTER TABLE purchase_order_lines ADD CONSTRAINT purchase_order_lines_chk CHECK (
  "qtyMilli" > 0 AND "freeQtyMilli" >= 0 AND "receivedQtyMilli" >= 0 AND "unitPriceMinor" >= 0
  AND "taxRate" BETWEEN 0 AND 10000 AND coalesce("discountRate", 0) BETWEEN 0 AND 10000 AND "totalMinor" >= 0
);

ALTER TABLE purchase_receipts DROP CONSTRAINT IF EXISTS purchase_receipts_money_chk;
ALTER TABLE purchase_receipts ADD CONSTRAINT purchase_receipts_money_chk CHECK (
  "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "taxableMinor" >= 0 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0
  AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0
  AND "paidMinor" >= 0 AND "balanceMinor" >= 0 AND "paidMinor" <= "totalMinor"
  AND (kind = 'receipt' OR "originalReceiptId" IS NOT NULL)
);
ALTER TABLE purchase_receipt_lines DROP CONSTRAINT IF EXISTS purchase_receipt_lines_chk;
ALTER TABLE purchase_receipt_lines ADD CONSTRAINT purchase_receipt_lines_chk CHECK (
  "qtyMilli" > 0 AND "freeQtyMilli" >= 0 AND "returnedQtyMilli" BETWEEN 0 AND "qtyMilli"
  AND "unitPriceMinor" >= 0 AND "taxRate" BETWEEN 0 AND 10000 AND coalesce("discountRate", 0) BETWEEN 0 AND 10000
  AND "taxableMinor" >= 0 AND "totalMinor" >= 0 AND coalesce("mrpMinor", 0) >= 0 AND coalesce("salePriceMinor", 0) >= 0
);
ALTER TABLE purchase_receipt_taxes DROP CONSTRAINT IF EXISTS purchase_receipt_taxes_chk;
ALTER TABLE purchase_receipt_taxes ADD CONSTRAINT purchase_receipt_taxes_chk CHECK (
  "taxRate" BETWEEN 0 AND 10000 AND "taxableMinor" >= 0 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0
);

ALTER TABLE supplier_payments DROP CONSTRAINT IF EXISTS supplier_payments_amount_chk;
ALTER TABLE supplier_payments ADD CONSTRAINT supplier_payments_amount_chk CHECK ("amountMinor" > 0);
ALTER TABLE supplier_payment_allocations DROP CONSTRAINT IF EXISTS supplier_payment_allocations_amount_chk;
ALTER TABLE supplier_payment_allocations ADD CONSTRAINT supplier_payment_allocations_amount_chk CHECK ("amountMinor" > 0);

-- One posted receipt for each part of a supplier's bill. The service decides what is a further part (duplicates.ts);
-- this holds even if two servers, or code that forgets to ask, save the same bill at once. Cancelled receipts do not count.
CREATE UNIQUE INDEX IF NOT EXISTS purchase_receipts_bill_uq ON purchase_receipts ("organizationId", "supplierId", "billKey", "billYear", "billPart")
  WHERE kind = 'receipt' AND status = 'posted' AND "billKey" IS NOT NULL;

ALTER TABLE purchase_receipt_lines DROP CONSTRAINT IF EXISTS purchase_receipt_lines_rejected_chk;
ALTER TABLE purchase_receipt_lines ADD CONSTRAINT purchase_receipt_lines_rejected_chk CHECK (coalesce("rejectedQtyMilli", 0) >= 0);
