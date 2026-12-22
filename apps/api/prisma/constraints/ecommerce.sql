-- E-commerce CHECK constraints. Idempotent (drop, then add): applied with prisma/rls.sql by scripts/apply-rls.mjs.

ALTER TABLE storefronts DROP CONSTRAINT IF EXISTS storefronts_slug_chk;
ALTER TABLE storefronts ADD CONSTRAINT storefronts_slug_chk CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$');
ALTER TABLE storefronts DROP CONSTRAINT IF EXISTS storefronts_amounts_chk;
ALTER TABLE storefronts ADD CONSTRAINT storefronts_amounts_chk
  CHECK ("codMaxMinor" >= 0 AND "shippingFeeMinor" >= 0 AND "freeShippingAboveMinor" >= 0);

ALTER TABLE online_listings DROP CONSTRAINT IF EXISTS online_listings_sort_chk;
ALTER TABLE online_listings ADD CONSTRAINT online_listings_sort_chk CHECK (sort >= 0);

ALTER TABLE coupons DROP CONSTRAINT IF EXISTS coupons_amounts_chk;
ALTER TABLE coupons ADD CONSTRAINT coupons_amounts_chk CHECK (
  rate BETWEEN 0 AND 10000 AND "flatMinor" >= 0 AND "maxDiscountMinor" >= 0 AND "minOrderMinor" >= 0
  AND "usageLimit" >= 0 AND "perCustomerLimit" >= 0 AND "usedCount" >= 0
);
ALTER TABLE coupons DROP CONSTRAINT IF EXISTS coupons_code_upper_chk;
ALTER TABLE coupons ADD CONSTRAINT coupons_code_upper_chk CHECK (code = upper(code));
ALTER TABLE coupons DROP CONSTRAINT IF EXISTS coupons_validity_chk;
ALTER TABLE coupons ADD CONSTRAINT coupons_validity_chk CHECK ("validFrom" IS NULL OR "validTo" IS NULL OR "validTo" >= "validFrom");

ALTER TABLE coupon_uses DROP CONSTRAINT IF EXISTS coupon_uses_count_chk;
ALTER TABLE coupon_uses ADD CONSTRAINT coupon_uses_count_chk CHECK (count >= 0);

ALTER TABLE online_orders DROP CONSTRAINT IF EXISTS online_orders_amounts_chk;
ALTER TABLE online_orders ADD CONSTRAINT online_orders_amounts_chk CHECK (
  "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "shippingMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0
  AND "discountMinor" <= "subtotalMinor"
  AND ("payAmountMinor" IS NULL OR "payAmountMinor" >= 0) AND ("refundAmountMinor" IS NULL OR "refundAmountMinor" >= 0)
);
-- A COD order never carries an online payment status, and an online order never a COD one.
ALTER TABLE online_orders DROP CONSTRAINT IF EXISTS online_orders_payment_chk;
ALTER TABLE online_orders ADD CONSTRAINT online_orders_payment_chk CHECK (
  ("paymentMethod" = 'cod' AND "paymentStatus" IN ('cod_pending', 'cod_collected', 'not_applicable', 'refunded'))
  OR ("paymentMethod" = 'online' AND "paymentStatus" IN ('pending', 'paid', 'refund_pending', 'refunded', 'not_applicable'))
);
-- Shipped (and later) orders have their invoice.
ALTER TABLE online_orders DROP CONSTRAINT IF EXISTS online_orders_invoice_chk;
ALTER TABLE online_orders ADD CONSTRAINT online_orders_invoice_chk
  CHECK (status NOT IN ('shipped', 'delivered', 'rto', 'returned') OR "invoiceId" IS NOT NULL);

ALTER TABLE online_order_lines DROP CONSTRAINT IF EXISTS online_order_lines_amounts_chk;
ALTER TABLE online_order_lines ADD CONSTRAINT online_order_lines_amounts_chk CHECK (
  "qtyMilli" > 0 AND "lineNo" >= 0 AND "unitPriceMinor" >= 0 AND "discountMinor" >= 0 AND "totalMinor" >= 0
  AND ("mrpMinor" IS NULL OR "mrpMinor" >= 0)
);

ALTER TABLE online_order_credit_notes DROP CONSTRAINT IF EXISTS online_order_credit_notes_total_chk;
ALTER TABLE online_order_credit_notes ADD CONSTRAINT online_order_credit_notes_total_chk CHECK ("totalMinor" >= 0);
