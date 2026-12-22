-- =============================================================================================================
-- GoDevsFlow — step 2: sample data (DML) for two small businesses, written the way the application writes it.
--
-- Run connected to godevsflow_sql (after 01_schema_ddl.sql), as the owner. One transaction: all or nothing.
--
--   Sri Lakshmi Stores (Coimbatore, Tamil Nadu) — a grocery store
--     • chart of accounts, 2 roles, 2 staff users, 5 products, 2 customers, 1 supplier
--     • opening stock  → stock movements + balances + an opening journal
--     • 3 bills: cash (walk-in), UPI (regular customer), on credit (a trader)  → lines, GST summary, payments,
--       stock out, a sales journal and a cost-of-sales journal for each
--     • a part payment from the trader against the credit bill  → receipt, allocation, journal
--   Nilgiri Bakes (Ooty) — a second organisation, so you can see tenant isolation (05_constraint_and_rls_scenarios.sql)
--
-- Units used everywhere in the database:
--   money  …Minor  = paise         (₹140.00 → 14000)
--   qty    …Milli  = thousandths   (2 pcs → 2000)
--   rates  taxRate = basis points  (5 % → 500, 18 % → 1800)
-- These are sample rows for practising SQL. The users cannot sign in (they have no real password hash); to use the
-- app itself, register a business in the app or run the demo seed (pnpm db:seed).
-- =============================================================================================================

BEGIN;

-- ---- Organisations, branches, warehouses ---------------------------------------------------------------------
INSERT INTO organizations (id, name, slug, "legalName", gstin, phone, email, industry, address, "updatedAt") VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Sri Lakshmi Stores', 'sri-lakshmi-stores', 'Sri Lakshmi Stores', '33AAAPL1234C1Z5', '+91 94430 11111', 'owner@srilakshmi.example',
   'supermarket', '{"line1": "12 Raja Street", "city": "Coimbatore", "state": "Tamil Nadu", "stateCode": "33", "pincode": "641001"}', now()),
  ('b0000000-0000-4000-8000-000000000001', 'Nilgiri Bakes', 'nilgiri-bakes', 'Nilgiri Bakes', '33AABFN5678D1Z2', '+91 94430 22222', 'owner@nilgiribakes.example',
   'restaurant', '{"line1": "4 Charing Cross", "city": "Ooty", "state": "Tamil Nadu", "stateCode": "33", "pincode": "643001"}', now());

INSERT INTO branches (id, "organizationId", name, code, gstin, "isDefault", "updatedAt") VALUES
  ('a0000000-0000-4000-8001-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Town Hall', 'CBE', '33AAAPL1234C1Z5', true, now()),
  ('b0000000-0000-4000-8001-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Charing Cross', 'OTY', '33AABFN5678D1Z2', true, now());

INSERT INTO warehouses (id, "organizationId", name, code, "branchId", type, "updatedAt") VALUES
  ('a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Shop floor', 'CBE-SHOP', 'a0000000-0000-4000-8001-000000000001', 'store', now()),
  ('b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Bakery store', 'OTY-STORE', 'b0000000-0000-4000-8001-000000000001', 'store', now());

-- ---- Roles, permissions, users --------------------------------------------------------------------------------
INSERT INTO roles (id, "organizationId", name, key, description, system, "updatedAt") VALUES
  ('a0000000-0000-4000-8003-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Owner', 'owner', 'Full access', true, now()),
  ('a0000000-0000-4000-8003-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Cashier', 'cashier', 'Billing counter only', true, now()),
  ('b0000000-0000-4000-8003-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Owner', 'owner', 'Full access', true, now());

INSERT INTO role_permissions ("organizationId", "roleId", permission) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8003-000000000002', 'sales.create'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8003-000000000002', 'sales.view'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8003-000000000002', 'customers.view');

-- passwordHash '!' can never match a password, so these sample users cannot sign in.
INSERT INTO users (id, "organizationId", email, "passwordHash", name, phone, "allBranches", "updatedAt") VALUES
  ('a0000000-0000-4000-8004-000000000001', 'a0000000-0000-4000-8000-000000000001', 'lakshmi@srilakshmi.example', '!', 'Lakshmi Narayanan', '+91 94430 11111', true, now()),
  ('a0000000-0000-4000-8004-000000000002', 'a0000000-0000-4000-8000-000000000001', 'karthik@srilakshmi.example', '!', 'Karthik (cashier)', '+91 94430 11112', false, now()),
  ('b0000000-0000-4000-8004-000000000001', 'b0000000-0000-4000-8000-000000000001', 'meera@nilgiribakes.example', '!', 'Meera Joseph', '+91 94430 22222', true, now());

INSERT INTO user_roles ("organizationId", "userId", "roleId") VALUES
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8004-000000000001', 'a0000000-0000-4000-8003-000000000001'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8004-000000000002', 'a0000000-0000-4000-8003-000000000002'),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8004-000000000001', 'b0000000-0000-4000-8003-000000000001');

UPDATE organizations SET "ownerUserId" = 'a0000000-0000-4000-8004-000000000001' WHERE id = 'a0000000-0000-4000-8000-000000000001';
UPDATE organizations SET "ownerUserId" = 'b0000000-0000-4000-8004-000000000001' WHERE id = 'b0000000-0000-4000-8000-000000000001';

-- ---- Chart of accounts (the app's default chart, for both organisations) ---------------------------------------
INSERT INTO accounts (id, "organizationId", code, name, type, subtype, system, "updatedAt")
SELECT gen_random_uuid(), o.id, c.code, c.name, c.type::"AccountType", c.subtype, true, now()
FROM (VALUES ('a0000000-0000-4000-8000-000000000001'::uuid), ('b0000000-0000-4000-8000-000000000001'::uuid)) AS o(id)
CROSS JOIN (VALUES
  ('1000', 'Cash in hand', 'asset', 'cash'), ('1010', 'Bank account', 'asset', 'bank'), ('1020', 'UPI & card settlements', 'asset', 'bank'),
  ('1100', 'Accounts receivable', 'asset', 'receivable'), ('1150', 'Employee advances', 'asset', NULL), ('1200', 'Inventory', 'asset', 'inventory'),
  ('1210', 'Work in progress', 'asset', 'wip'), ('1300', 'GST input credit (expenses)', 'asset', 'tax'), ('1301', 'Input CGST', 'asset', 'tax'),
  ('1302', 'Input SGST', 'asset', 'tax'), ('1303', 'Input IGST', 'asset', 'tax'), ('1304', 'Input cess', 'asset', 'tax'),
  ('1500', 'Furniture & equipment', 'asset', 'fixed'), ('1590', 'Accumulated depreciation', 'asset', 'accumulated_depreciation'),
  ('2000', 'Accounts payable', 'liability', 'payable'), ('2100', 'Output CGST', 'liability', 'tax'), ('2101', 'Output SGST', 'liability', 'tax'),
  ('2102', 'Output IGST', 'liability', 'tax'), ('2103', 'Output cess', 'liability', 'tax'), ('2200', 'Customer store credit', 'liability', NULL),
  ('2300', 'Salaries payable', 'liability', 'payroll'), ('2310', 'Provident fund payable', 'liability', 'payroll'), ('2320', 'ESI payable', 'liability', 'payroll'),
  ('2330', 'Professional tax payable', 'liability', 'payroll'), ('2340', 'TDS payable', 'liability', 'payroll'),
  ('3000', 'Owner''s capital', 'equity', NULL), ('3100', 'Retained earnings', 'equity', NULL), ('3200', 'Opening balance equity', 'equity', NULL),
  ('4000', 'Sales', 'income', 'sales'), ('4100', 'Service income', 'income', 'sales'), ('4900', 'Other income', 'income', NULL),
  ('4910', 'Gain on disposal of assets', 'income', NULL), ('4920', 'Interest received', 'income', NULL),
  ('5000', 'Cost of goods sold', 'expense', 'cogs'), ('5200', 'Stock adjustments & shrinkage', 'expense', 'cogs'), ('5300', 'Production wastage', 'expense', 'cogs'),
  ('6000', 'Salaries & wages', 'expense', 'payroll'), ('6010', 'Employer PF contribution', 'expense', 'payroll'), ('6020', 'Employer ESI contribution', 'expense', 'payroll'),
  ('6100', 'Rent', 'expense', NULL), ('6200', 'Electricity & utilities', 'expense', NULL), ('6300', 'Transport & freight', 'expense', NULL),
  ('6400', 'Rounding off', 'expense', NULL), ('6500', 'General expenses', 'expense', NULL), ('6600', 'Loyalty redemptions', 'expense', NULL),
  ('6700', 'Repairs & maintenance', 'expense', NULL), ('6800', 'Marketing', 'expense', NULL), ('6900', 'Bank charges', 'expense', NULL),
  ('6950', 'Depreciation', 'expense', 'depreciation'), ('6960', 'Loss on disposal of assets', 'expense', NULL)
) AS c(code, name, type, subtype);

-- ---- Catalogue ------------------------------------------------------------------------------------------------
INSERT INTO categories (id, "organizationId", name, "updatedAt") VALUES
  ('a0000000-0000-4000-8005-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Staples', now()),
  ('a0000000-0000-4000-8005-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Personal care', now()),
  ('b0000000-0000-4000-8005-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Bakery', now());

-- Prices here exclude GST ("priceIncludesTax" = false) so the arithmetic below is easy to follow.
INSERT INTO products (id, "organizationId", name, sku, barcode, "categoryId", unit, hsn, "taxRate", "priceIncludesTax",
                      "salePriceMinor", "mrpMinor", "purchasePriceMinor", "avgCostMinor", "reorderLevelMilli", "reorderQtyMilli", "updatedAt") VALUES
  ('a0000000-0000-4000-8006-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Toor Dal 1 kg',       'DAL-1KG',  '8901000000011', 'a0000000-0000-4000-8005-000000000001', 'pcs', '0713', 500,  false, 14000, 15500, 12000, 12000, 20000, 50000, now()),
  ('a0000000-0000-4000-8006-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Sunflower Oil 1 L',   'OIL-1L',   '8901000000028', 'a0000000-0000-4000-8005-000000000001', 'pcs', '1512', 500,  false, 16500, 18000, 14500, 14500, 15000, 40000, now()),
  ('a0000000-0000-4000-8006-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Bath Soap 100 g',     'SOAP-100', '8901000000035', 'a0000000-0000-4000-8005-000000000002', 'pcs', '3401', 1800, false,  4500,  5500,  3500,  3500, 30000, 100000, now()),
  ('a0000000-0000-4000-8006-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Basmati Rice 5 kg',   'RICE-5KG', '8901000000042', 'a0000000-0000-4000-8005-000000000001', 'pcs', '1006', 500,  false, 52000, 56000, 46000, 46000, 18000, 20000, now()),
  ('a0000000-0000-4000-8006-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Tea Powder 250 g',    'TEA-250',  '8901000000059', 'a0000000-0000-4000-8005-000000000001', 'pcs', '0902', 500,  false, 13000, 14500, 11000, 11000, 20000, 60000, now()),
  ('b0000000-0000-4000-8006-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Plum Cake 500 g',     'CAKE-500', NULL,            'b0000000-0000-4000-8005-000000000001', 'pcs', '1905', 1800, false, 50000, NULL,  30000, 30000,  3000, 10000, now()),
  ('b0000000-0000-4000-8006-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Milk Bread 400 g',    'BREAD-400', NULL,           'b0000000-0000-4000-8005-000000000001', 'pcs', '1905', 0,    false,  4000, 4500,   2500,  2500, 10000, 30000, now());
-- Note: reorder level 20000 = 20 pcs; Basmati Rice is set at 18 so it shows up in the low-stock check after the sales.

-- ---- Parties --------------------------------------------------------------------------------------------------
INSERT INTO customers (id, "organizationId", name, phone, email, gstin, "stateCode", "priceTier", "creditLimitMinor", "creditDays", "balanceMinor", "updatedAt") VALUES
  ('a0000000-0000-4000-8007-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Priya Ramesh',  '+91 98940 33333', NULL, NULL, '33', 'retail', 0, 0, 0, now()),
  ('a0000000-0000-4000-8007-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Anand Traders', '+91 98940 44444', 'accounts@anandtraders.example', '33AAKFA9876E1Z9', '33', 'wholesale', 5000000, 30, 173000, now());

INSERT INTO suppliers (id, "organizationId", name, phone, gstin, "stateCode", "paymentTermsDays", "updatedAt") VALUES
  ('a0000000-0000-4000-8008-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Kongu Wholesale Distributors', '+91 422 255 5555', '33AAACK4321F1Z1', '33', 15, now());

-- ---- Opening stock (1 Dec 2026) -------------------------------------------------------------------------------
-- valueMinor = unitCostMinor × qtyMilli / 1000. Opening value: ₹31,100 for the store, ₹3,750 for the bakery.
INSERT INTO stock_movements (id, "organizationId", date, "productId", "warehouseId", "branchId", type, "qtyMilli", "unitCostMinor", "valueMinor", "balanceAfterMilli", "refKind", reason) VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-01 09:00+05:30', 'a0000000-0000-4000-8006-000000000001', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'opening',  50000, 12000, 600000,  50000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-01 09:00+05:30', 'a0000000-0000-4000-8006-000000000002', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'opening',  40000, 14500, 580000,  40000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-01 09:00+05:30', 'a0000000-0000-4000-8006-000000000003', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'opening', 100000,  3500, 350000, 100000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-01 09:00+05:30', 'a0000000-0000-4000-8006-000000000004', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'opening',  20000, 46000, 920000,  20000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-01 09:00+05:30', 'a0000000-0000-4000-8006-000000000005', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'opening',  60000, 11000, 660000,  60000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', '2026-12-01 07:00+05:30', 'b0000000-0000-4000-8006-000000000001', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001', 'opening',  10000, 30000, 300000,  10000, 'opening', 'Opening stock'),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', '2026-12-01 07:00+05:30', 'b0000000-0000-4000-8006-000000000002', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001', 'opening',  30000,  2500,  75000,  30000, 'opening', 'Opening stock');

-- ---- Sales invoices -------------------------------------------------------------------------------------------
-- Header totals must satisfy the CHECK constraints: taxMinor = cgst + sgst + igst + cess, and intra-state bills
-- (both parties in Tamil Nadu, state 33) carry CGST + SGST, never IGST.
INSERT INTO sales_invoices (id, "organizationId", number, date, "branchId", "warehouseId", "customerId", "customerName", "customerPhone", "customerGstin", "customerStateCode", "placeOfSupply",
                            "subtotalMinor", "taxableMinor", "cgstMinor", "sgstMinor", "taxMinor", "totalMinor", "paidMinor", "balanceMinor", "tenderedMinor", "changeMinor",
                            status, "costMinor", "createdBy", "createdByName", "updatedAt") VALUES
  -- INV 1: walk-in, cash. 2 × Toor Dal (₹280 @ 5 %) + 3 × Soap (₹135 @ 18 %)
  ('a0000000-0000-4000-8009-000000000001', 'a0000000-0000-4000-8000-000000000001', 'INV/CBE/26-27/00001', '2026-12-15 10:12+05:30', 'a0000000-0000-4000-8001-000000000001', 'a0000000-0000-4000-8002-000000000001',
   NULL, 'Walk-in customer', NULL, NULL, '33', '33',  41500,  41500, 1915, 1915, 3830,  45330,  45330,      0, 50000, 4670, 'paid',    34500, 'a0000000-0000-4000-8004-000000000002', 'Karthik (cashier)', now()),
  -- INV 2: Priya, UPI. 2 × Oil (₹330 @ 5 %) + 1 × Tea (₹130 @ 5 %)
  ('a0000000-0000-4000-8009-000000000002', 'a0000000-0000-4000-8000-000000000001', 'INV/CBE/26-27/00002', '2026-12-16 18:40+05:30', 'a0000000-0000-4000-8001-000000000001', 'a0000000-0000-4000-8002-000000000001',
   'a0000000-0000-4000-8007-000000000001', 'Priya Ramesh', '+91 98940 33333', NULL, '33', '33',  46000,  46000, 1150, 1150, 2300,  48300,  48300,      0, NULL, NULL, 'paid',    40000, 'a0000000-0000-4000-8004-000000000002', 'Karthik (cashier)', now()),
  -- INV 3: Anand Traders, on credit. 5 × Basmati Rice (₹2,600 @ 5 %). ₹1,000 paid later by bank (receipt below) → partial.
  ('a0000000-0000-4000-8009-000000000003', 'a0000000-0000-4000-8000-000000000001', 'INV/CBE/26-27/00003', '2026-12-18 11:05+05:30', 'a0000000-0000-4000-8001-000000000001', 'a0000000-0000-4000-8002-000000000001',
   'a0000000-0000-4000-8007-000000000002', 'Anand Traders', '+91 98940 44444', '33AAKFA9876E1Z9', '33', '33', 260000, 260000, 6500, 6500, 13000, 273000, 100000, 173000, NULL, NULL, 'partial', 230000, 'a0000000-0000-4000-8004-000000000001', 'Lakshmi Narayanan', now()),
  -- Bakery INV 1: cash. 1 × Plum Cake (₹500 @ 18 %) + 2 × Bread (₹80, GST exempt)
  ('b0000000-0000-4000-8009-000000000001', 'b0000000-0000-4000-8000-000000000001', 'INV/OTY/26-27/00001', '2026-12-15 08:30+05:30', 'b0000000-0000-4000-8001-000000000001', 'b0000000-0000-4000-8002-000000000001',
   NULL, 'Walk-in customer', NULL, NULL, '33', '33',  58000,  58000, 4500, 4500, 9000,  67000,  67000,      0, 70000, 3000, 'paid',    35000, 'b0000000-0000-4000-8004-000000000001', 'Meera Joseph', now());

INSERT INTO sales_invoice_lines (id, "organizationId", "invoiceId", "lineNo", "productId", name, sku, hsn, unit, "qtyMilli", "unitPriceMinor", "taxRate", "priceIncludesTax",
                                 "grossMinor", "taxableMinor", "cgstMinor", "sgstMinor", "totalMinor", "costMinor") VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000001', 1, 'a0000000-0000-4000-8006-000000000001', 'Toor Dal 1 kg',     'DAL-1KG',  '0713', 'pcs', 2000, 14000,  500, false,  28000,  28000,  700,  700,  29400,  24000),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000001', 2, 'a0000000-0000-4000-8006-000000000003', 'Bath Soap 100 g',   'SOAP-100', '3401', 'pcs', 3000,  4500, 1800, false,  13500,  13500, 1215, 1215,  15930,  10500),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000002', 1, 'a0000000-0000-4000-8006-000000000002', 'Sunflower Oil 1 L', 'OIL-1L',   '1512', 'pcs', 2000, 16500,  500, false,  33000,  33000,  825,  825,  34650,  29000),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000002', 2, 'a0000000-0000-4000-8006-000000000005', 'Tea Powder 250 g',  'TEA-250',  '0902', 'pcs', 1000, 13000,  500, false,  13000,  13000,  325,  325,  13650,  11000),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000003', 1, 'a0000000-0000-4000-8006-000000000004', 'Basmati Rice 5 kg', 'RICE-5KG', '1006', 'pcs', 5000, 52000,  500, false, 260000, 260000, 6500, 6500, 273000, 230000),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 1, 'b0000000-0000-4000-8006-000000000001', 'Plum Cake 500 g',   'CAKE-500', '1905', 'pcs', 1000, 50000, 1800, false,  50000,  50000, 4500, 4500,  59000,  30000),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 2, 'b0000000-0000-4000-8006-000000000002', 'Milk Bread 400 g',  'BREAD-400', '1905', 'pcs', 2000,  4000,    0, false,   8000,   8000,    0,    0,   8000,   5000);

-- GST summary per rate (what the printed bill and GSTR-1 use)
INSERT INTO sales_invoice_taxes (id, "organizationId", "invoiceId", seq, "taxRate", "taxableMinor", "cgstMinor", "sgstMinor") VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000001', 1,  500,  28000,  700,  700),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000001', 2, 1800,  13500, 1215, 1215),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000002', 1,  500,  46000, 1150, 1150),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000003', 1,  500, 260000, 6500, 6500),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 1,    0,   8000,    0,    0),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 2, 1800,  50000, 4500, 4500);

-- Payments taken at the counter (the credit bill has none; its money comes in through a receipt)
INSERT INTO sales_invoice_payments (id, "organizationId", "invoiceId", "lineNo", method, "amountMinor", reference) VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000001', 1, 'cash', 45330, NULL),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8009-000000000002', 1, 'upi',  48300, 'UPI ref 634512987001'),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 1, 'cash', 67000, NULL);

-- Stock out for every line (negative quantity, valued at average cost)
INSERT INTO stock_movements (id, "organizationId", date, "productId", "warehouseId", "branchId", type, "qtyMilli", "unitCostMinor", "valueMinor", "balanceAfterMilli", "refKind", "refId", "refNumber") VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-15 10:12+05:30', 'a0000000-0000-4000-8006-000000000001', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', -2000, 12000,  -24000, 48000, 'sales_invoice', 'a0000000-0000-4000-8009-000000000001', 'INV/CBE/26-27/00001'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-15 10:12+05:30', 'a0000000-0000-4000-8006-000000000003', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', -3000,  3500,  -10500, 97000, 'sales_invoice', 'a0000000-0000-4000-8009-000000000001', 'INV/CBE/26-27/00001'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-16 18:40+05:30', 'a0000000-0000-4000-8006-000000000002', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', -2000, 14500,  -29000, 38000, 'sales_invoice', 'a0000000-0000-4000-8009-000000000002', 'INV/CBE/26-27/00002'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-16 18:40+05:30', 'a0000000-0000-4000-8006-000000000005', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', -1000, 11000,  -11000, 59000, 'sales_invoice', 'a0000000-0000-4000-8009-000000000002', 'INV/CBE/26-27/00002'),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', '2026-12-18 11:05+05:30', 'a0000000-0000-4000-8006-000000000004', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', -5000, 46000, -230000, 15000, 'sales_invoice', 'a0000000-0000-4000-8009-000000000003', 'INV/CBE/26-27/00003'),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', '2026-12-15 08:30+05:30', 'b0000000-0000-4000-8006-000000000001', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001', 'sale', -1000, 30000,  -30000,  9000, 'sales_invoice', 'b0000000-0000-4000-8009-000000000001', 'INV/OTY/26-27/00001'),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', '2026-12-15 08:30+05:30', 'b0000000-0000-4000-8006-000000000002', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001', 'sale', -2000,  2500,   -5000, 28000, 'sales_invoice', 'b0000000-0000-4000-8009-000000000001', 'INV/OTY/26-27/00001');

-- Current stock on hand = opening − sold (the app keeps this row in step with every movement)
INSERT INTO stock_balances (id, "organizationId", "productId", "warehouseId", "branchId", "qtyMilli", "updatedAt") VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000001', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 48000, now()),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000002', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 38000, now()),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000003', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 97000, now()),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000004', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 15000, now()),
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000005', 'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 59000, now()),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8006-000000000001', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001',  9000, now()),
  (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8006-000000000002', 'b0000000-0000-4000-8002-000000000001', 'b0000000-0000-4000-8001-000000000001', 28000, now());

-- ---- Customer receipt: Anand Traders pays ₹1,000 by bank transfer against INV 3 ------------------------------
INSERT INTO customer_receipts (id, "organizationId", number, date, "branchId", "customerId", "amountMinor", method, reference, note, "createdBy", "updatedAt") VALUES
  ('a0000000-0000-4000-8011-000000000001', 'a0000000-0000-4000-8000-000000000001', 'RCT/26-27/00001', '2026-12-20 12:00+05:30', 'a0000000-0000-4000-8001-000000000001',
   'a0000000-0000-4000-8007-000000000002', 100000, 'bank', 'NEFT UTR SBIN0261220001', 'Part payment', 'a0000000-0000-4000-8004-000000000001', now());
INSERT INTO customer_receipt_allocations (id, "organizationId", "receiptId", "invoiceId", number, "amountMinor") VALUES
  (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8011-000000000001', 'a0000000-0000-4000-8009-000000000003', 'INV/CBE/26-27/00003', 100000);

-- ---- Journals (double entry) ----------------------------------------------------------------------------------
-- Every entry's debits must equal its credits and its totalMinor; the deferred trigger journal_lines_balanced
-- checks that at COMMIT. Account ids are looked up by code.
INSERT INTO journal_entries (id, "organizationId", number, date, kind, "sourceKind", "sourceId", "sourceNumber", "postingKey", memo, "branchId", "totalMinor", "createdBy") VALUES
  ('a0000000-0000-4000-8010-000000000001', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000001', '2026-12-01 09:00+05:30', 'manual', NULL, NULL, NULL, NULL, 'Opening stock', 'a0000000-0000-4000-8001-000000000001', 3110000, 'a0000000-0000-4000-8004-000000000001'),
  ('a0000000-0000-4000-8010-000000000002', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000002', '2026-12-15 10:12+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000001', 'INV/CBE/26-27/00001', 'sale:a0000000-0000-4000-8009-000000000001', 'Sale INV/CBE/26-27/00001', 'a0000000-0000-4000-8001-000000000001', 45330, NULL),
  ('a0000000-0000-4000-8010-000000000003', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000003', '2026-12-15 10:12+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000001', 'INV/CBE/26-27/00001', 'cogs:a0000000-0000-4000-8009-000000000001', 'Cost of sale INV/CBE/26-27/00001', 'a0000000-0000-4000-8001-000000000001', 34500, NULL),
  ('a0000000-0000-4000-8010-000000000004', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000004', '2026-12-16 18:40+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000002', 'INV/CBE/26-27/00002', 'sale:a0000000-0000-4000-8009-000000000002', 'Sale INV/CBE/26-27/00002', 'a0000000-0000-4000-8001-000000000001', 48300, NULL),
  ('a0000000-0000-4000-8010-000000000005', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000005', '2026-12-16 18:40+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000002', 'INV/CBE/26-27/00002', 'cogs:a0000000-0000-4000-8009-000000000002', 'Cost of sale INV/CBE/26-27/00002', 'a0000000-0000-4000-8001-000000000001', 40000, NULL),
  ('a0000000-0000-4000-8010-000000000006', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000006', '2026-12-18 11:05+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000003', 'INV/CBE/26-27/00003', 'sale:a0000000-0000-4000-8009-000000000003', 'Sale INV/CBE/26-27/00003', 'a0000000-0000-4000-8001-000000000001', 273000, NULL),
  ('a0000000-0000-4000-8010-000000000007', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000007', '2026-12-18 11:05+05:30', 'auto', 'sales_invoice', 'a0000000-0000-4000-8009-000000000003', 'INV/CBE/26-27/00003', 'cogs:a0000000-0000-4000-8009-000000000003', 'Cost of sale INV/CBE/26-27/00003', 'a0000000-0000-4000-8001-000000000001', 230000, NULL),
  ('a0000000-0000-4000-8010-000000000008', 'a0000000-0000-4000-8000-000000000001', 'JV/26-27/000008', '2026-12-20 12:00+05:30', 'auto', 'customer_receipt', 'a0000000-0000-4000-8011-000000000001', 'RCT/26-27/00001', 'receipt:a0000000-0000-4000-8011-000000000001', 'Receipt RCT/26-27/00001 from Anand Traders', 'a0000000-0000-4000-8001-000000000001', 100000, NULL),
  ('b0000000-0000-4000-8010-000000000001', 'b0000000-0000-4000-8000-000000000001', 'JV/26-27/000001', '2026-12-01 07:00+05:30', 'manual', NULL, NULL, NULL, NULL, 'Opening stock', 'b0000000-0000-4000-8001-000000000001', 375000, 'b0000000-0000-4000-8004-000000000001'),
  ('b0000000-0000-4000-8010-000000000002', 'b0000000-0000-4000-8000-000000000001', 'JV/26-27/000002', '2026-12-15 08:30+05:30', 'auto', 'sales_invoice', 'b0000000-0000-4000-8009-000000000001', 'INV/OTY/26-27/00001', 'sale:b0000000-0000-4000-8009-000000000001', 'Sale INV/OTY/26-27/00001', 'b0000000-0000-4000-8001-000000000001', 67000, NULL),
  ('b0000000-0000-4000-8010-000000000003', 'b0000000-0000-4000-8000-000000000001', 'JV/26-27/000003', '2026-12-15 08:30+05:30', 'auto', 'sales_invoice', 'b0000000-0000-4000-8009-000000000001', 'INV/OTY/26-27/00001', 'cogs:b0000000-0000-4000-8009-000000000001', 'Cost of sale INV/OTY/26-27/00001', 'b0000000-0000-4000-8001-000000000001', 35000, NULL);

INSERT INTO journal_lines (id, "organizationId", "entryId", "lineNo", "accountId", "accountCode", "accountName", "debitMinor", "creditMinor", "partyType", "partyId", note)
SELECT gen_random_uuid(), j.org, j.entry, j.line_no, a.id, a.code, a.name, j.debit, j.credit, j.party_type::"PartyType", j.party_id, j.note
FROM (VALUES
  -- org, entry, line, account, debit, credit, party type, party id, note
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8010-000000000001'::uuid, 1, '1200', 3110000,       0, NULL, NULL::uuid, NULL),
  ('a0000000-0000-4000-8000-000000000001',       'a0000000-0000-4000-8010-000000000001',       2, '3200',       0, 3110000, NULL, NULL, NULL),
  -- INV 1: cash in, sales and output GST out
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000002', 1, '1000', 45330,     0, NULL, NULL, 'cash'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000002', 2, '4000',     0, 41500, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000002', 3, '2100',     0,  1915, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000002', 4, '2101',     0,  1915, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000003', 1, '5000', 34500,     0, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000003', 2, '1200',     0, 34500, NULL, NULL, NULL),
  -- INV 2: UPI settlement account
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000004', 1, '1020', 48300,     0, NULL, NULL, 'upi'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000004', 2, '4000',     0, 46000, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000004', 3, '2100',     0,  1150, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000004', 4, '2101',     0,  1150, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000005', 1, '5000', 40000,     0, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000005', 2, '1200',     0, 40000, NULL, NULL, NULL),
  -- INV 3: on credit → receivable from the customer
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000006', 1, '1100', 273000,      0, 'customer', 'a0000000-0000-4000-8007-000000000002', NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000006', 2, '4000',      0, 260000, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000006', 3, '2100',      0,   6500, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000006', 4, '2101',      0,   6500, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000007', 1, '5000', 230000,      0, NULL, NULL, NULL),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000007', 2, '1200',      0, 230000, NULL, NULL, NULL),
  -- Receipt: bank in, receivable down
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000008', 1, '1010', 100000,      0, NULL, NULL, 'bank'),
  ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8010-000000000008', 2, '1100',      0, 100000, 'customer', 'a0000000-0000-4000-8007-000000000002', NULL),
  -- Bakery
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000001', 1, '1200', 375000,      0, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000001', 2, '3200',      0, 375000, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000002', 1, '1000',  67000,      0, NULL, NULL, 'cash'),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000002', 2, '4000',      0,  58000, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000002', 3, '2100',      0,   4500, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000002', 4, '2101',      0,   4500, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000003', 1, '5000',  35000,      0, NULL, NULL, NULL),
  ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8010-000000000003', 2, '1200',      0,  35000, NULL, NULL, NULL)
) AS j(org, entry, line_no, code, debit, credit, party_type, party_id, note)
JOIN accounts a ON a."organizationId" = j.org AND a.code = j.code;

-- ---- Document counters (so the app's next numbers continue the series) ---------------------------------------
INSERT INTO sequences ("organizationId", key, value) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'INV:CBE:2026-27', 3),
  ('a0000000-0000-4000-8000-000000000001', 'RCT::2026-27', 1),
  ('a0000000-0000-4000-8000-000000000001', 'JV::2026-27', 8),
  ('b0000000-0000-4000-8000-000000000001', 'INV:OTY:2026-27', 1),
  ('b0000000-0000-4000-8000-000000000001', 'JV::2026-27', 3);

COMMIT;

-- Next: 03_select_all_tables.sql to look around, 04_checks_and_reports.sql for the business checks.
