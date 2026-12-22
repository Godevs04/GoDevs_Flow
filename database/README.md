# GoDevsFlow database in plain SQL

Scripts to build the whole GoDevsFlow database by hand, fill it with sample data, and check it. Use them in pgAdmin,
psql or any other PostgreSQL client. The application itself does not need them: it builds its database with
`pnpm db:migrate`, and these scripts produce exactly the same schema.

| Script | What it does | Run it on |
|---|---|---|
| `sql/00_create_roles_and_database.sql` | Creates the application role `gdf_app` and an empty database `godevsflow_sql` | `postgres` |
| `sql/01_schema_ddl.sql` | **DDL**: all 249 tables, enum types, primary, foreign and unique keys, indexes, CHECK constraints, triggers, row-level security, grants | `godevsflow_sql` |
| `sql/02_sample_data_dml.sql` | **DML**: two sample businesses (a grocery store and a bakery) with products, customers, opening stock, bills, a customer payment and all their journals | `godevsflow_sql` |
| `sql/03_select_all_tables.sql` | `SELECT * … LIMIT 100` for every table, grouped by module | any GoDevsFlow database |
| `sql/04_checks_and_reports.sql` | Business checks (trial balance, stock and GST reconciliation, numbering gaps…) and reports (P&L, day book, GST summary, ageing, low stock, schema information) | any GoDevsFlow database |
| `sql/05_constraint_and_rls_scenarios.sql` | Tries 17 things that must be refused (unbalanced journal, IGST on a local bill, cross-tenant data…), shows tenant isolation as the app's login, and practises UPDATE/INSERT inside a rolled-back transaction | `godevsflow_sql` |

`01` and `03` are **generated** from the Prisma migrations: never edit them by hand. After a schema change, run
`pnpm db:sql:export`. CI fails if they are out of date. `00`, `02`, `04` and `05` are written by hand.

## Opening it in pgAdmin

1. Start PostgreSQL if it is not running: `brew services start postgresql@17`.
2. Open **pgAdmin 4** from Applications. The first time, it asks you to set a master password; this protects
   passwords saved in pgAdmin only.
3. **Register the server**: right-click **Servers → Register → Server…**
   - *General → Name*: `Local PostgreSQL 17`
   - *Connection → Host*: `localhost`, *Port*: `5432`, *Maintenance database*: `postgres`
   - *Username*: your macOS user name (run `whoami` in Terminal). *Password*: leave it empty. Homebrew's
     PostgreSQL trusts local connections.
4. Expand the server → **Databases → postgres**, open **Tools → Query Tool**, open
   `00_create_roles_and_database.sql` (folder icon) and press **F5**.
5. Refresh **Databases**, select **godevsflow_sql**, open a new Query Tool there, and run `01`, then `02`, each with F5.
6. Open `03`, `04` or `05`. To run a single query, select it and press F5. Messages such as the OK lines
   from `05` appear on the **Messages** tab.

The same with psql:

```sh
cd database/sql
psql -d postgres -f 00_create_roles_and_database.sql
psql -d godevsflow_sql -v ON_ERROR_STOP=1 -f 01_schema_ddl.sql
psql -d godevsflow_sql -v ON_ERROR_STOP=1 -f 02_sample_data_dml.sql
psql -d godevsflow_sql -f 04_checks_and_reports.sql
psql -d godevsflow_sql -f 05_constraint_and_rls_scenarios.sql
```

To start again: `DROP DATABASE godevsflow_sql;` (run from `postgres`), then repeat from step 4.

## Reading the data

- **Money** columns end in `Minor` and hold **paise**: `14000` is ₹140.00. There are no floating-point amounts anywhere.
- **Quantities** end in `Milli` and hold **thousandths**: `2000` is 2 pieces, `1500` is 1.5 kg.
- **Rates** are **basis points**: `taxRate` `500` is 5 %, `1800` is 18 %.
- Every business table has `"organizationId"`. Connected as **yourself** (the owner) you see every organisation.
  Connected as **gdf_app** (the API's login) you see nothing until you choose one:
  `SELECT set_config('app.org_id', '<organisation id>', false);`. Part 2 of `05` walks through this.

### Why some names need double quotes

Table names are lowercase (`sales_invoices`), so they need no quotes, and the scripts don't use any. Column names
are camelCase because the application's code uses them that way. PostgreSQL folds unquoted names to lowercase, so
`organizationId` written without quotes becomes `organizationid`, which does not exist. CamelCase columns and the enum
types (`"AccountType"`) must therefore be written in double quotes:

```sql
SELECT number, "totalMinor" / 100.0 AS total_rupees FROM sales_invoices WHERE "organizationId" = '…';
```

pgAdmin's auto-complete (Ctrl+Space) inserts the quotes for you. A few lowercase column names that are also SQL
keywords keep their quotes too: `"group"`, `"end"`, `"order"`, `"user"` and similar.

## Sample data at a glance

| | Sri Lakshmi Stores (grocery, Coimbatore) | Nilgiri Bakes (bakery, Ooty) |
|---|---|---|
| Organisation id | `a0000000-0000-4000-8000-000000000001` | `b0000000-0000-4000-8000-000000000001` |
| Products | 5 (Toor Dal, Oil, Soap, Rice, Tea) | 2 (Plum Cake, Bread) |
| Opening stock | ₹31,100 | ₹3,750 |
| Bills | 3: cash ₹453.30, UPI ₹483.00, credit ₹2,730.00 | 1: cash ₹670.00 |
| Payments | Anand Traders paid ₹1,000 by NEFT; ₹1,730 still due | |
| Profit | ₹430.00 | ₹230.00 |

Every CHECK query in `04` returns no rows on this data and on the full demo seed. The sample users cannot sign in to
the app (they have no real password). To use the app, register a business there or run the demo seed (`pnpm db:seed`).
