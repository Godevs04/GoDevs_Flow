-- Sales rules (see prisma/schema/sales.prisma).

ALTER TABLE sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_money_chk;
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_money_chk CHECK (
  "billDiscountMinor" >= 0 AND "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "taxableMinor" >= 0
  AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0
  AND "paidMinor" >= 0 AND "balanceMinor" >= 0 AND "costMinor" >= 0
  AND coalesce("tenderedMinor", 0) >= 0 AND coalesce("changeMinor", 0) >= 0
  AND "loyaltyEarned" >= 0 AND "loyaltyRedeemed" >= 0
);
-- GST is either intra-state (CGST + SGST) or inter-state (IGST), never both.
ALTER TABLE sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_gst_chk;
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_gst_chk CHECK (
  "taxMinor" = "cgstMinor" + "sgstMinor" + "igstMinor" + "cessMinor"
  AND (CASE WHEN "interState" THEN "cgstMinor" = 0 AND "sgstMinor" = 0 ELSE "igstMinor" = 0 END)
);
ALTER TABLE sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_state_chk;
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_state_chk CHECK (
  (kind = 'invoice' OR "originalInvoiceId" IS NOT NULL)
  AND (kind = 'credit_note' OR status IN ('paid', 'partial', 'unpaid', 'void'))
  AND (status <> 'void' OR ("voidedAt" IS NOT NULL AND "balanceMinor" = 0))
  AND "dispatchSeq" >= 0
);

ALTER TABLE sales_invoice_lines DROP CONSTRAINT IF EXISTS sales_invoice_lines_chk;
ALTER TABLE sales_invoice_lines ADD CONSTRAINT sales_invoice_lines_chk CHECK (
  "qtyMilli" > 0 AND "returnedQtyMilli" BETWEEN 0 AND "qtyMilli"
  AND "taxRate" BETWEEN 0 AND 10000 AND "cessRate" BETWEEN 0 AND 10000 AND coalesce("discountRate", 0) BETWEEN 0 AND 10000
  AND "unitPriceMinor" >= 0 AND "grossMinor" >= 0 AND "discountMinor" >= 0 AND "taxableMinor" >= 0
  AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "totalMinor" >= 0 AND "costMinor" >= 0
);
ALTER TABLE sales_invoice_line_batches DROP CONSTRAINT IF EXISTS sales_invoice_line_batches_qty_chk;
ALTER TABLE sales_invoice_line_batches ADD CONSTRAINT sales_invoice_line_batches_qty_chk CHECK ("qtyMilli" > 0);
ALTER TABLE sales_invoice_taxes DROP CONSTRAINT IF EXISTS sales_invoice_taxes_chk;
ALTER TABLE sales_invoice_taxes ADD CONSTRAINT sales_invoice_taxes_chk CHECK (
  "taxRate" BETWEEN 0 AND 10000 AND "taxableMinor" >= 0 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0
);
-- Redeemed store credit names its credit note.
ALTER TABLE sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_chk;
ALTER TABLE sales_invoice_payments ADD CONSTRAINT sales_invoice_payments_chk CHECK ("amountMinor" >= 0 AND ("creditNoteId" IS NULL OR method = 'credit_note'));

ALTER TABLE customer_receipts DROP CONSTRAINT IF EXISTS customer_receipts_amount_chk;
ALTER TABLE customer_receipts ADD CONSTRAINT customer_receipts_amount_chk CHECK ("amountMinor" > 0);
ALTER TABLE customer_receipt_allocations DROP CONSTRAINT IF EXISTS customer_receipt_allocations_amount_chk;
ALTER TABLE customer_receipt_allocations ADD CONSTRAINT customer_receipt_allocations_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE register_shifts DROP CONSTRAINT IF EXISTS register_shifts_chk;
ALTER TABLE register_shifts ADD CONSTRAINT register_shifts_chk CHECK (
  "openingFloatMinor" >= 0 AND coalesce("countedCashMinor", 0) >= 0
  AND (status = 'open' OR ("closedAt" IS NOT NULL AND "countedCashMinor" IS NOT NULL))
);
-- One open shift per cashier, and per branch register.
CREATE UNIQUE INDEX IF NOT EXISTS register_shifts_open_user_uq ON register_shifts ("organizationId", "openedBy") WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS register_shifts_open_register_uq ON register_shifts ("organizationId", "branchId", register) WHERE status = 'open';
ALTER TABLE register_cash_movements DROP CONSTRAINT IF EXISTS register_cash_movements_amount_chk;
ALTER TABLE register_cash_movements ADD CONSTRAINT register_cash_movements_amount_chk CHECK ("amountMinor" > 0);

ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_money_chk;
ALTER TABLE quotations ADD CONSTRAINT quotations_money_chk CHECK (
  revision >= 1 AND "billDiscountMinor" >= 0 AND "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "taxableMinor" >= 0
  AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "cessMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0
  AND (status <> 'converted' OR num_nonnulls("convertedInvoiceId", "convertedOrderId") = 1)
);
ALTER TABLE quotation_lines DROP CONSTRAINT IF EXISTS quotation_lines_chk;
ALTER TABLE quotation_lines ADD CONSTRAINT quotation_lines_chk CHECK (
  "qtyMilli" > 0 AND "taxRate" BETWEEN 0 AND 10000 AND "cessRate" BETWEEN 0 AND 10000 AND coalesce("discountRate", 0) BETWEEN 0 AND 10000
  AND "unitPriceMinor" >= 0 AND "taxableMinor" >= 0 AND "totalMinor" >= 0
);

ALTER TABLE delivery_challans DROP CONSTRAINT IF EXISTS delivery_challans_chk;
ALTER TABLE delivery_challans ADD CONSTRAINT delivery_challans_chk CHECK (
  "valueMinor" >= 0 AND coalesce(packages, 1) >= 1 AND coalesce("weightKg", 0) >= 0
  AND (status <> 'cancelled' OR "cancelledAt" IS NOT NULL)
);
ALTER TABLE delivery_challan_lines DROP CONSTRAINT IF EXISTS delivery_challan_lines_qty_chk;
ALTER TABLE delivery_challan_lines ADD CONSTRAINT delivery_challan_lines_qty_chk CHECK ("qtyMilli" > 0 AND "valueMinor" >= 0 AND "lineIndex" >= 0);

ALTER TABLE sales_orders DROP CONSTRAINT IF EXISTS sales_orders_chk;
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_chk CHECK ("totalMinor" >= 0);
-- Never more delivered or kept than was ordered.
ALTER TABLE sales_order_lines DROP CONSTRAINT IF EXISTS sales_order_lines_chk;
ALTER TABLE sales_order_lines ADD CONSTRAINT sales_order_lines_chk CHECK (
  "qtyMilli" > 0 AND "unitPriceMinor" >= 0 AND "discountRate" BETWEEN 0 AND 10000 AND "discountMinor" >= 0 AND "taxRate" BETWEEN 0 AND 10000 AND "totalMinor" >= 0
  AND "fulfilledQtyMilli" >= 0 AND "heldQtyMilli" >= 0 AND "fulfilledQtyMilli" + "heldQtyMilli" <= "qtyMilli"
);
