-- =============================================================================================================
-- GoDevsFlow — step 4: business checks and reports in plain SQL.
--
-- Read-only: nothing here changes data. Run one query at a time (select it, F5 in pgAdmin) or the whole file.
-- Works on any GoDevsFlow database: the sample data from 02, the demo seed, or a real one.
-- As the owner you see every organisation, so most queries group by organisation.
--
-- "CHECK" queries describe a rule the data must obey: they should return NO ROWS. Any row they return is a problem.
-- "REPORT" queries show information.
-- Units: amount / 100.0 → rupees (paise in the database);  qty / 1000.0 → units;  rate / 100.0 → percent.
-- =============================================================================================================

-- Stop with a clear message if this is not a GoDevsFlow database (e.g. the Query Tool was opened on "postgres").
DO $$
BEGIN
  IF to_regclass('public.accounts') IS NULL OR to_regclass('public.sales_invoices') IS NULL THEN
    RAISE EXCEPTION 'Database "%" has no GoDevsFlow tables.', current_database()
      USING HINT = 'In pgAdmin open the Query Tool on godevsflow_sql (Databases → godevsflow_sql → Tools → Query Tool), or build it first with 00, 01 and 02.';
  END IF;
END $$;


-- =============================================================================================================
-- A. Overview
-- =============================================================================================================

-- REPORT A1: exact row count of every table that has data (counts every table, so it takes a moment on big data)
SELECT table_name, rows
FROM (SELECT t.table_name,
             (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', t.table_name), false, true, '')))[1]::text::bigint AS rows
      FROM information_schema.tables t
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE') counted
WHERE rows > 0
ORDER BY rows DESC, table_name;

-- REPORT A2: organisations at a glance
SELECT o.name, o.industry, o.status,
       (SELECT count(*) FROM branches b       WHERE b."organizationId" = o.id) AS branches,
       (SELECT count(*) FROM users u          WHERE u."organizationId" = o.id) AS users,
       (SELECT count(*) FROM products p       WHERE p."organizationId" = o.id) AS products,
       (SELECT count(*) FROM customers c      WHERE c."organizationId" = o.id) AS customers,
       (SELECT count(*) FROM sales_invoices s WHERE s."organizationId" = o.id AND s.kind = 'invoice') AS invoices,
       (SELECT round(coalesce(sum(s."totalMinor"), 0) / 100.0, 2) FROM sales_invoices s WHERE s."organizationId" = o.id AND s.kind = 'invoice' AND s.status <> 'void') AS sales_rupees
FROM organizations o
ORDER BY o.name;

-- REPORT A3: who can do what (users, their roles and how many permissions each role has)
SELECT o.name AS organisation, u.name AS user_name, u.email, u.status, r.name AS role,
       (SELECT count(*) FROM role_permissions rp WHERE rp."roleId" = r.id) AS permissions
FROM users u
JOIN organizations o ON o.id = u."organizationId"
LEFT JOIN user_roles ur ON ur."userId" = u.id
LEFT JOIN roles r ON r.id = ur."roleId"
ORDER BY o.name, u.name;


-- =============================================================================================================
-- B. Accounting
-- =============================================================================================================

-- CHECK B1: journals that do not balance (debits ≠ credits, or ≠ the entry total). Must return no rows.
SELECT e."organizationId", e.number, e.memo, e."totalMinor",
       sum(l."debitMinor") AS debit, sum(l."creditMinor") AS credit
FROM journal_entries e
JOIN journal_lines l ON l."entryId" = e.id
GROUP BY e.id
HAVING sum(l."debitMinor") <> sum(l."creditMinor") OR sum(l."debitMinor") <> e."totalMinor";

-- REPORT B2: trial balance per organisation (total debit must equal total credit)
SELECT o.name AS organisation, a.code, a.name AS account, a.type,
       round(sum(l."debitMinor") / 100.0, 2)  AS debit_rupees,
       round(sum(l."creditMinor") / 100.0, 2) AS credit_rupees,
       round((sum(l."debitMinor") - sum(l."creditMinor")) / 100.0, 2) AS balance_rupees
FROM journal_lines l
JOIN accounts a       ON a.id = l."accountId"
JOIN organizations o  ON o.id = l."organizationId"
GROUP BY o.name, a.code, a.name, a.type
ORDER BY o.name, a.code;

-- CHECK B3: trial balance totals that do not agree. Must return no rows.
SELECT "organizationId", sum("debitMinor") AS debit, sum("creditMinor") AS credit
FROM journal_lines
GROUP BY "organizationId"
HAVING sum("debitMinor") <> sum("creditMinor");

-- REPORT B4: profit and loss per organisation
SELECT o.name AS organisation,
       round(sum(CASE WHEN a.type = 'income'  THEN l."creditMinor" - l."debitMinor" ELSE 0 END) / 100.0, 2) AS income_rupees,
       round(sum(CASE WHEN a.subtype = 'cogs' THEN l."debitMinor" - l."creditMinor" ELSE 0 END) / 100.0, 2) AS cost_of_sales_rupees,
       round(sum(CASE WHEN a.type = 'expense' AND a.subtype IS DISTINCT FROM 'cogs' THEN l."debitMinor" - l."creditMinor" ELSE 0 END) / 100.0, 2) AS other_expenses_rupees,
       round(sum(CASE WHEN a.type = 'income'  THEN l."creditMinor" - l."debitMinor"
                WHEN a.type = 'expense' THEN l."creditMinor" - l."debitMinor" ELSE 0 END) / 100.0, 2) AS net_profit_rupees
FROM journal_lines l
JOIN accounts a      ON a.id = l."accountId"
JOIN organizations o ON o.id = l."organizationId"
GROUP BY o.name
ORDER BY o.name;

-- CHECK B5: balance sheet equation (assets = liabilities + equity + profit so far). Must return no rows.
SELECT o.name,
       sum(CASE WHEN a.type = 'asset' THEN l."debitMinor" - l."creditMinor" ELSE 0 END) AS assets,
       sum(CASE WHEN a.type IN ('liability', 'equity', 'income', 'expense') THEN l."creditMinor" - l."debitMinor" ELSE 0 END) AS liabilities_equity_profit
FROM journal_lines l
JOIN accounts a      ON a.id = l."accountId"
JOIN organizations o ON o.id = l."organizationId"
GROUP BY o.name
HAVING sum(CASE WHEN a.type = 'asset' THEN l."debitMinor" - l."creditMinor" ELSE 0 END)
    <> sum(CASE WHEN a.type IN ('liability', 'equity', 'income', 'expense') THEN l."creditMinor" - l."debitMinor" ELSE 0 END);

-- REPORT B6: ledger of one account with a running balance (change the code: 1000 cash, 1010 bank, 1100 receivables…)
SELECT o.name AS organisation, e.date::date AS date, e.number, e.memo,
       round(l."debitMinor" / 100.0, 2) AS debit, round(l."creditMinor" / 100.0, 2) AS credit,
       round(sum(l."debitMinor" - l."creditMinor") OVER (PARTITION BY l."organizationId" ORDER BY e.date, e.number) / 100.0, 2) AS running_balance
FROM journal_lines l
JOIN journal_entries e ON e.id = l."entryId"
JOIN organizations o   ON o.id = l."organizationId"
WHERE l."accountCode" = '1100'
ORDER BY o.name, e.date, e.number;

-- CHECK B7: each customer's stored balance must equal what the ledger says they owe. Must return no rows.
SELECT c.name, c."balanceMinor" AS stored_balance,
       coalesce(sum(l."debitMinor" - l."creditMinor"), 0) AS ledger_balance
FROM customers c
LEFT JOIN journal_lines l ON l."organizationId" = c."organizationId" AND l."partyType" = 'customer' AND l."partyId" = c.id AND l."accountCode" = '1100'
GROUP BY c.id
HAVING c."balanceMinor" <> coalesce(sum(l."debitMinor" - l."creditMinor"), 0);


-- =============================================================================================================
-- C. Sales and GST
-- =============================================================================================================

-- CHECK C1: invoice headers that do not equal the sum of their lines. Must return no rows.
SELECT s.number, s."taxableMinor", sum(li."taxableMinor") AS lines_taxable, s."taxMinor",
       sum(li."cgstMinor" + li."sgstMinor" + li."igstMinor" + li."cessMinor") AS lines_tax
FROM sales_invoices s
JOIN sales_invoice_lines li ON li."invoiceId" = s.id
GROUP BY s.id
HAVING s."taxableMinor" <> sum(li."taxableMinor")
    OR s."taxMinor" <> sum(li."cgstMinor" + li."sgstMinor" + li."igstMinor" + li."cessMinor");

-- CHECK C2: a bill's total must be taxable + tax + round-off. Must return no rows.
SELECT number, kind, "taxableMinor", "taxMinor", "roundOffMinor", "totalMinor"
FROM sales_invoices
WHERE status <> 'void' AND "totalMinor" <> "taxableMinor" + "taxMinor" + "roundOffMinor";

-- CHECK C2b: on an invoice, paid + still due must equal the total, less whatever credit notes against it took
-- off the balance (a return against an unpaid bill, e.g. a cash-on-delivery parcel sent back). Must return no rows.
SELECT s.number, s."totalMinor", s."paidMinor", s."balanceMinor",
       coalesce((SELECT sum(c."totalMinor") FROM sales_invoices c WHERE c."originalInvoiceId" = s.id AND c.status <> 'void'), 0) AS credit_notes
FROM sales_invoices s
WHERE s.kind = 'invoice' AND s.status <> 'void'
  AND (s."paidMinor" + s."balanceMinor" > s."totalMinor"
       OR (s."paidMinor" + s."balanceMinor" < s."totalMinor"
           AND NOT EXISTS (SELECT 1 FROM sales_invoices c WHERE c."originalInvoiceId" = s.id AND c.status <> 'void')));

-- CHECK C3: the GST summary per rate must agree with the lines. Must return no rows.
WITH by_lines AS (
  SELECT "invoiceId", "taxRate", sum("taxableMinor") AS taxable, sum("cgstMinor") AS cgst, sum("sgstMinor") AS sgst, sum("igstMinor") AS igst
  FROM sales_invoice_lines GROUP BY 1, 2
)
SELECT s.number, b."taxRate", b.taxable, t."taxableMinor" AS summary_taxable
FROM by_lines b
JOIN sales_invoices s ON s.id = b."invoiceId"
LEFT JOIN sales_invoice_taxes t ON t."invoiceId" = b."invoiceId" AND t."taxRate" = b."taxRate"
WHERE t.id IS NULL OR t."taxableMinor" <> b.taxable OR t."cgstMinor" <> b.cgst OR t."sgstMinor" <> b.sgst OR t."igstMinor" <> b.igst;

-- CHECK C4: money received at the counter + receipts must equal "paidMinor". Must return no rows.
SELECT s.number, s."paidMinor",
       coalesce((SELECT sum(p."amountMinor") FROM sales_invoice_payments p WHERE p."invoiceId" = s.id), 0)
     + coalesce((SELECT sum(a."amountMinor") FROM customer_receipt_allocations a WHERE a."invoiceId" = s.id), 0) AS received
FROM sales_invoices s
WHERE s.kind = 'invoice' AND s.status <> 'void'
  AND s."paidMinor" <> coalesce((SELECT sum(p."amountMinor") FROM sales_invoice_payments p WHERE p."invoiceId" = s.id), 0)
                     + coalesce((SELECT sum(a."amountMinor") FROM customer_receipt_allocations a WHERE a."invoiceId" = s.id), 0);

-- CHECK C5: gaps in invoice numbering (GST law expects a continuous series). Must return no rows.
WITH n AS (
  SELECT "organizationId", regexp_replace(number, '[0-9]+$', '') AS series,
         substring(number from '([0-9]+)$')::int AS seq
  FROM sales_invoices
)
SELECT "organizationId", series, seq + 1 AS first_missing
FROM (SELECT *, lead(seq) OVER (PARTITION BY "organizationId", series ORDER BY seq) AS next_seq FROM n) x
WHERE next_seq IS NOT NULL AND next_seq <> seq + 1;

-- REPORT C6: day book — sales by day and payment method
SELECT o.name AS organisation, s.date::date AS day, p.method,
       count(DISTINCT s.id) AS bills, round(sum(p."amountMinor") / 100.0, 2) AS amount_rupees
FROM sales_invoices s
JOIN sales_invoice_payments p ON p."invoiceId" = s.id
JOIN organizations o ON o.id = s."organizationId"
WHERE s.kind = 'invoice' AND s.status <> 'void'
GROUP BY o.name, s.date::date, p.method
ORDER BY o.name, day, p.method;

-- REPORT C7: GST summary by rate (the GSTR-1 rate-wise view) for a month
SELECT o.name AS organisation, round(t."taxRate" / 100.0, 2) AS gst_percent,
       round(sum(t."taxableMinor") / 100.0, 2) AS taxable, round(sum(t."cgstMinor") / 100.0, 2) AS cgst,
       round(sum(t."sgstMinor") / 100.0, 2) AS sgst, round(sum(t."igstMinor") / 100.0, 2) AS igst
FROM sales_invoice_taxes t
JOIN sales_invoices s ON s.id = t."invoiceId"
JOIN organizations o  ON o.id = t."organizationId"
WHERE s.status <> 'void' AND s.date >= '2026-12-01' AND s.date < '2027-01-01'
GROUP BY o.name, t."taxRate"
ORDER BY o.name, t."taxRate";

-- REPORT C8: B2B invoices (customer has a GSTIN) vs B2C — GSTR-1 splits them
SELECT o.name AS organisation, CASE WHEN s."customerGstin" IS NULL THEN 'B2C' ELSE 'B2B' END AS kind,
       count(*) AS invoices, round(sum(s."taxableMinor") / 100.0, 2) AS taxable, round(sum(s."taxMinor") / 100.0, 2) AS tax
FROM sales_invoices s
JOIN organizations o ON o.id = s."organizationId"
WHERE s.kind = 'invoice' AND s.status <> 'void'
GROUP BY o.name, 2
ORDER BY o.name, 2;

-- REPORT C9: best-selling products and their margin
SELECT o.name AS organisation, li.name AS product,
       round(sum(li."qtyMilli") / 1000.0, 3) AS qty_sold,
       round(sum(li."taxableMinor") / 100.0, 2) AS revenue, round(sum(li."costMinor") / 100.0, 2) AS cost,
       round(100.0 * (sum(li."taxableMinor") - sum(li."costMinor")) / nullif(sum(li."taxableMinor"), 0), 1) AS margin_percent
FROM sales_invoice_lines li
JOIN sales_invoices s ON s.id = li."invoiceId"
JOIN organizations o  ON o.id = li."organizationId"
WHERE s.kind = 'invoice' AND s.status <> 'void'
GROUP BY o.name, li.name
ORDER BY o.name, revenue DESC;

-- REPORT C10: who owes money, and for how long (receivables ageing as of today)
SELECT o.name AS organisation, s."customerName", s.number, s.date::date AS invoice_date,
       round(s."balanceMinor" / 100.0, 2) AS outstanding_rupees,
       current_date - s.date::date AS days_old,
       CASE WHEN current_date - s.date::date <= 30 THEN '0-30'
            WHEN current_date - s.date::date <= 60 THEN '31-60'
            WHEN current_date - s.date::date <= 90 THEN '61-90' ELSE '90+' END AS bucket
FROM sales_invoices s
JOIN organizations o ON o.id = s."organizationId"
WHERE s."balanceMinor" > 0 AND s.status <> 'void'
ORDER BY o.name, days_old DESC;


-- =============================================================================================================
-- D. Inventory
-- =============================================================================================================

-- CHECK D1: stock on hand must equal the sum of all movements. Must return no rows.
SELECT p.name AS product, w.name AS warehouse, b."qtyMilli" AS on_hand, coalesce(m.moved, 0) AS sum_of_movements
FROM stock_balances b
JOIN products p   ON p.id = b."productId"
JOIN warehouses w ON w.id = b."warehouseId"
LEFT JOIN (SELECT "productId", "warehouseId", "batchId", sum("qtyMilli") AS moved
           FROM stock_movements GROUP BY 1, 2, 3) m
       ON m."productId" = b."productId" AND m."warehouseId" = b."warehouseId" AND m."batchId" IS NOT DISTINCT FROM b."batchId"
WHERE b."qtyMilli" <> coalesce(m.moved, 0);

-- CHECK D2: every sale line must have a matching stock-out movement (for stocked products). Must return no rows.
SELECT s.number, li.name, li."qtyMilli"
FROM sales_invoice_lines li
JOIN sales_invoices s ON s.id = li."invoiceId"
JOIN products p       ON p.id = li."productId" AND p."trackInventory"
WHERE s.kind = 'invoice' AND s.status <> 'void'
  AND NOT EXISTS (SELECT 1 FROM stock_movements m
                  WHERE m."refId" = s.id AND m."productId" = li."productId" AND m.type = 'sale');

-- REPORT D3: stock valuation at today's average cost, per organisation and product (an estimate; D4 checks the books)
SELECT o.name AS organisation, p.name AS product, round(sum(b."qtyMilli") / 1000.0, 3) AS on_hand,
       round(p."avgCostMinor" / 100.0, 2) AS avg_cost, round(sum(b."qtyMilli") * p."avgCostMinor" / 1000 / 100.0, 2) AS value_rupees
FROM stock_balances b
JOIN products p      ON p.id = b."productId"
JOIN organizations o ON o.id = b."organizationId"
GROUP BY o.name, p.id
ORDER BY o.name, value_rupees DESC;

-- CHECK D4: the Inventory account (1200) must equal the value recorded on every stock movement, plus goods
-- dispatched between warehouses but not yet received (in transit: no longer in the sending warehouse, not yet in the
-- receiving one, still the business's stock). Each movement's value is rounded to the paisa, so a difference of a
-- few rupees is rounding; anything bigger is a real gap. Must return no rows.
SELECT o.name, gl.v AS inventory_account, mv.v AS movement_value, coalesce(tr.v, 0) AS in_transit,
       gl.v - mv.v - coalesce(tr.v, 0) AS difference
FROM organizations o
JOIN (SELECT "organizationId" AS id, sum("debitMinor" - "creditMinor") AS v FROM journal_lines WHERE "accountCode" = '1200' GROUP BY 1) gl USING (id)
JOIN (SELECT "organizationId" AS id, sum("valueMinor") AS v FROM stock_movements GROUP BY 1) mv USING (id)
LEFT JOIN (SELECT t."organizationId" AS id, sum(l."qtyMilli" * l."unitCostMinor" / 1000) AS v
           FROM stock_transfers t JOIN stock_transfer_lines l ON l."transferId" = t.id
           WHERE t.status = 'in_transit' GROUP BY 1) tr USING (id)
WHERE abs(gl.v - mv.v - coalesce(tr.v, 0)) > 500;   -- ₹5 tolerance for rounding

-- CHECK D7: a product whose stock value has gone negative while it still has stock. It means items were costed
-- out above what they cost to bring in (for example an average cost that ignored free or harvested units).
-- Must return no rows.
SELECT o.name AS organisation, p.name AS product, round(sum(m."qtyMilli") / 1000.0, 3) AS on_hand,
       round(sum(m."valueMinor") / 100.0, 2) AS stock_value_rupees, round(p."avgCostMinor" / 100.0, 2) AS avg_cost
FROM stock_movements m
JOIN products p      ON p.id = m."productId"
JOIN organizations o ON o.id = m."organizationId"
GROUP BY o.name, p.id
HAVING sum(m."qtyMilli") >= 0 AND sum(m."valueMinor") < -500;

-- REPORT D5: low stock — at or below the reorder level, with the suggested order quantity
SELECT o.name AS organisation, p.name AS product, round(sum(b."qtyMilli") / 1000.0, 3) AS on_hand,
       round(p."reorderLevelMilli" / 1000.0, 3) AS reorder_level, round(p."reorderQtyMilli" / 1000.0, 3) AS suggested_order
FROM products p
JOIN organizations o ON o.id = p."organizationId"
LEFT JOIN stock_balances b ON b."productId" = p.id
WHERE p."trackInventory" AND p.status = 'active'
GROUP BY o.name, p.id
HAVING coalesce(sum(b."qtyMilli"), 0) <= p."reorderLevelMilli"
ORDER BY o.name, p.name;

-- REPORT D6: stock card — every movement of one product with the running balance (change the SKU)
SELECT m.date, m.type, m."refNumber", round(m."qtyMilli" / 1000.0, 3) AS qty,
       round(sum(m."qtyMilli") OVER (PARTITION BY m."productId", m."warehouseId" ORDER BY m.date, m."createdAt") / 1000.0, 3) AS running_qty,
       round(m."unitCostMinor" / 100.0, 2) AS unit_cost
FROM stock_movements m
JOIN products p ON p.id = m."productId"
WHERE p.sku = 'RICE-5KG'
ORDER BY m.date, m."createdAt";


-- =============================================================================================================
-- E. Integrity checks that foreign keys cannot express
-- =============================================================================================================

-- CHECK E1: auto journals pointing at a sales invoice that does not exist. Must return no rows.
SELECT e.number, e."sourceKind", e."sourceId"
FROM journal_entries e
WHERE e."sourceKind" = 'sales_invoice'
  AND NOT EXISTS (SELECT 1 FROM sales_invoices s WHERE s.id = e."sourceId");

-- CHECK E2: every invoice that is not void has its sales journal (a ₹0 bill, e.g. a salon visit covered by a
-- prepaid package, has nothing to post). Must return no rows.
SELECT s.number
FROM sales_invoices s
WHERE s.kind = 'invoice' AND s.status <> 'void' AND s."totalMinor" > 0
  AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e."sourceKind" = 'sales_invoice' AND e."sourceId" = s.id);

-- CHECK E3: active users with no role (they could sign in but do nothing). Must return no rows.
SELECT o.name, u.email
FROM users u
JOIN organizations o ON o.id = u."organizationId"
WHERE u.status = 'active' AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur."userId" = u.id);


-- =============================================================================================================
-- F. The schema itself
-- =============================================================================================================

-- REPORT F1: which tables have row-level security (tenant isolation) and which do not
SELECT c.relname AS table_name, c.relrowsecurity AS rls_on,
       EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'tenant_isolation') AS has_tenant_policy
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relrowsecurity, c.relname;

-- REPORT F2: CHECK constraints (the business rules the database enforces)
SELECT conrelid::regclass AS table_name, conname AS constraint_name, pg_get_constraintdef(oid) AS rule
FROM pg_constraint
WHERE contype = 'c' AND connamespace = 'public'::regnamespace
ORDER BY 1, 2;

-- REPORT F3: foreign keys of one table (change the name)
SELECT conname AS constraint_name, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype = 'f' AND conrelid = 'public.sales_invoices'::regclass
ORDER BY 1;

-- REPORT F4: indexes of one table
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'sales_invoices' ORDER BY 1;

-- REPORT F5: triggers (e.g. journal_lines_balanced)
SELECT event_object_table AS table_name, trigger_name, action_timing, string_agg(event_manipulation, ', ') AS events
FROM information_schema.triggers
WHERE trigger_schema = 'public'
GROUP BY 1, 2, 3
ORDER BY 1, 2;

-- REPORT F6: biggest tables on disk
SELECT relname AS table_name, pg_size_pretty(pg_total_relation_size(relid)) AS total_size, n_live_tup AS approx_rows
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 20;

-- REPORT F7: columns of one table with types and defaults
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'products'
ORDER BY ordinal_position;
