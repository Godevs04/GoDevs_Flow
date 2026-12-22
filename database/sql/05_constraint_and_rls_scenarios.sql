-- =============================================================================================================
-- GoDevsFlow — step 5: try to break the rules, and watch the database refuse.
--
-- Run on godevsflow_sql after 02_sample_data_dml.sql, as the owner. Safe to run any number of times:
-- every attempt is rolled back, so no data changes. Results appear as NOTICE lines (pgAdmin: "Messages" tab).
--   OK …          the database refused, as it should
--   UNEXPECTED …  the database accepted something it should not have (the change is rolled back anyway)
-- =============================================================================================================


-- =============================================================================================================
-- Part 1. Constraints: wrong data cannot be saved, whoever writes it
-- =============================================================================================================

-- 1. A journal whose debits and credits differ (₹100 debit, ₹90 credit)
DO $$
DECLARE org uuid := 'a0000000-0000-4000-8000-000000000001'; e uuid := gen_random_uuid();
BEGIN
  SET CONSTRAINTS journal_lines_balanced IMMEDIATE;  -- normally checked at COMMIT; check now so we can catch it
  INSERT INTO journal_entries (id, "organizationId", number, date, kind, memo, "totalMinor") VALUES (e, org, 'TEST/1', now(), 'manual', 'Unbalanced', 10000);
  INSERT INTO journal_lines (id, "organizationId", "entryId", "lineNo", "accountId", "accountCode", "accountName", "debitMinor", "creditMinor")
    SELECT gen_random_uuid(), org, e, CASE code WHEN '1000' THEN 1 ELSE 2 END, id, code, name,
           CASE code WHEN '1000' THEN 10000 ELSE 0 END, CASE code WHEN '1000' THEN 0 ELSE 9000 END
    FROM accounts WHERE "organizationId" = org AND code IN ('1000', '4000');
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 1 unbalanced journal refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 1: unbalanced journal accepted';
END $$;

-- 2. A journal line with both a debit and a credit
DO $$
BEGIN
  UPDATE journal_lines SET "creditMinor" = 1 WHERE "debitMinor" > 0 AND "entryId" = 'a0000000-0000-4000-8010-000000000002';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 2 line with debit and credit refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 2';
END $$;

-- 3. A negative selling price
DO $$
BEGIN
  UPDATE products SET "salePriceMinor" = -100 WHERE sku = 'DAL-1KG';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 3 negative price refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 3';
END $$;

-- 4. A GST rate above 100 % (rates are basis points: 10000 = 100 %)
DO $$
BEGIN
  UPDATE products SET "taxRate" = 28000 WHERE sku = 'SOAP-100';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 4 impossible tax rate refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 4';
END $$;

-- 5. IGST on a bill inside Tamil Nadu (intra-state bills carry CGST + SGST only)
DO $$
BEGIN
  UPDATE sales_invoices SET "igstMinor" = 3830, "cgstMinor" = 0, "sgstMinor" = 0 WHERE number = 'INV/CBE/26-27/00001';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 5 IGST on an intra-state bill refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 5';
END $$;

-- 6. Tax total that is not CGST + SGST + IGST + cess
DO $$
BEGIN
  UPDATE sales_invoices SET "taxMinor" = 9999 WHERE number = 'INV/CBE/26-27/00002';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 6 tax total mismatch refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 6';
END $$;

-- 7. The same invoice number twice in one organisation
DO $$
BEGIN
  UPDATE sales_invoices SET number = 'INV/CBE/26-27/00001' WHERE number = 'INV/CBE/26-27/00002';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN unique_violation THEN RAISE NOTICE 'OK 7 duplicate invoice number refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 7';
END $$;

-- 8. …but another organisation may use the same number (numbering is per organisation)
DO $$
BEGIN
  UPDATE sales_invoices SET number = 'INV/CBE/26-27/00001' WHERE number = 'INV/OTY/26-27/00001';
  RAISE NOTICE 'OK 8 the bakery may use the number INV/CBE/26-27/00001 too (rolled back)';
  RAISE EXCEPTION 'undo';
EXCEPTION
  WHEN raise_exception THEN NULL;
  WHEN unique_violation THEN RAISE NOTICE 'UNEXPECTED 8: numbers are clashing across organisations';
END $$;

-- 9. A sale that puts stock IN (sales must have a negative quantity)
DO $$
BEGIN
  INSERT INTO stock_movements (id, "organizationId", "productId", "warehouseId", "branchId", type, "qtyMilli")
  VALUES (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8006-000000000001',
          'a0000000-0000-4000-8002-000000000001', 'a0000000-0000-4000-8001-000000000001', 'sale', 5000);
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 9 sale with positive quantity refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 9';
END $$;

-- 10. A bakery invoice line pointing at the grocery store's product (cross-tenant reference)
DO $$
BEGIN
  INSERT INTO sales_invoice_lines (id, "organizationId", "invoiceId", "lineNo", "productId", name, "qtyMilli")
  VALUES (gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8009-000000000001', 3,
          'a0000000-0000-4000-8006-000000000004', 'Basmati Rice 5 kg', 1000);
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN foreign_key_violation THEN RAISE NOTICE 'OK 10 cross-organisation product refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 10';
END $$;

-- 11. Deleting a product that has already been sold (history must stay intact)
DO $$
BEGIN
  DELETE FROM products WHERE sku = 'RICE-5KG';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN foreign_key_violation THEN RAISE NOTICE 'OK 11 deleting a sold product refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 11';
END $$;

-- 12. An account code that is not 4–6 digits
DO $$
BEGIN
  UPDATE accounts SET code = 'CASH' WHERE code = '1000' AND "organizationId" = 'a0000000-0000-4000-8000-000000000001';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 12 bad account code refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 12';
END $$;

-- 13. An e-mail address with capitals (sign-in compares lower-case addresses)
DO $$
BEGIN
  UPDATE users SET email = 'Lakshmi@SriLakshmi.example' WHERE email = 'lakshmi@srilakshmi.example';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 13 upper-case e-mail refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 13';
END $$;

-- 14. Paid + balance must be allowed only as non-negative amounts
DO $$
BEGIN
  UPDATE sales_invoices SET "balanceMinor" = -1 WHERE number = 'INV/CBE/26-27/00003';
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN check_violation THEN RAISE NOTICE 'OK 14 negative balance refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 14';
END $$;


-- =============================================================================================================
-- Part 2. Tenant isolation: what the application's own database login can see
--
-- The API connects as gdf_app, which is subject to row-level security. Before each request it sets
-- app.org_id to the signed-in user's organisation. Below we become gdf_app and do the same by hand.
-- Run these statements in order, one at a time if you like, and compare the results.
-- =============================================================================================================

SET ROLE gdf_app;
SELECT current_user;                                    -- gdf_app

-- No organisation chosen: nothing is visible (fails closed)
SELECT set_config('app.org_id', '', false);
SELECT count(*) AS products_visible FROM products;      -- 0

-- Sign in as the grocery store
SELECT set_config('app.org_id', 'a0000000-0000-4000-8000-000000000001', false);
SELECT name, sku FROM products ORDER BY name;            -- the 5 grocery products only
SELECT number, round("totalMinor" / 100.0, 2) AS total FROM sales_invoices ORDER BY number;   -- 3 store bills only

-- Switch to the bakery
SELECT set_config('app.org_id', 'b0000000-0000-4000-8000-000000000001', false);
SELECT name, sku FROM products ORDER BY name;            -- the 2 bakery products only
SELECT number, round("totalMinor" / 100.0, 2) AS total FROM sales_invoices ORDER BY number;   -- 1 bakery bill only

-- Even knowing the store's invoice id, the bakery cannot read it
SELECT count(*) AS store_invoice_seen_by_bakery FROM sales_invoices WHERE id = 'a0000000-0000-4000-8009-000000000001';  -- 0

-- …cannot change it (0 rows updated: the row is invisible)…
DO $$
DECLARE n int;
BEGIN
  UPDATE sales_invoices SET notes = 'tampered' WHERE id = 'a0000000-0000-4000-8009-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE NOTICE 'OK 15 the bakery updated 0 of the store''s invoices';
  ELSE RAISE EXCEPTION 'UNEXPECTED 15: % rows changed', n; END IF;
END $$;

-- …and cannot write a row into the store's books
DO $$
BEGIN
  INSERT INTO categories (id, "organizationId", name, "updatedAt") VALUES (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'Planted by the bakery', now());
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'OK 16 writing into another organisation refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 16';
END $$;

-- The audit log is append-only for the application: gdf_app may not edit or delete it
DO $$
BEGIN
  DELETE FROM audit_logs;
  RAISE EXCEPTION 'accepted';
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'OK 17 deleting audit history refused: %', SQLERRM;
  WHEN raise_exception THEN RAISE NOTICE 'UNEXPECTED 17';
END $$;

-- Back to yourself
SELECT set_config('app.org_id', '', false);
RESET ROLE;
SELECT current_user;                                    -- your own user again


-- =============================================================================================================
-- Part 3. Practise DML safely: change things inside a transaction, look, then ROLLBACK
-- =============================================================================================================

BEGIN;
  -- Raise the price of Toor Dal to ₹145
  UPDATE products SET "salePriceMinor" = 14500, "updatedAt" = now() WHERE sku = 'DAL-1KG';
  SELECT name, round("salePriceMinor" / 100.0, 2) AS price FROM products WHERE sku = 'DAL-1KG';

  -- Add a new customer
  INSERT INTO customers (id, "organizationId", name, phone, "updatedAt")
  VALUES (gen_random_uuid(), 'a0000000-0000-4000-8000-000000000001', 'Selvi Murugan', '+91 98940 55555', now());
  SELECT name, phone FROM customers WHERE "organizationId" = 'a0000000-0000-4000-8000-000000000001' ORDER BY name;

  -- Archive a category (the app never deletes master data that has history; it archives it)
  UPDATE categories SET "archivedAt" = now() WHERE name = 'Personal care';
ROLLBACK;   -- change to COMMIT to keep the changes

SELECT name, round("salePriceMinor" / 100.0, 2) AS price FROM products WHERE sku = 'DAL-1KG';   -- back to ₹140
