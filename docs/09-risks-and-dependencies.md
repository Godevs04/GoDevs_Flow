# Risks and Unresolved External Dependencies

| # | Risk / dependency | Impact | Mitigation / next step |
|---|---|---|---|
| 1 | Scope: 18 industry packs + full ERP is multi-quarter work for a team | Over-claiming completion | Phased checklist (`08-implementation-checklist.md`) marks only tested items done; industry acceptance matrix per pack |
| 2 | Razorpay credentials (test keys + webhook secret) | Gateway flows can't be verified end-to-end | Adapter + signature verification tested with fixtures; live sandbox test **BLOCKED** until `RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET` are provided |
| 3 | GST rules (CGST/SGST/IGST, cess, e-invoicing IRN, e-way bill) change | Wrong tax | Rates and rules are tenant configuration with effective dates; e-invoice/IRN via GSP is a separate integration — needs GSP selection by product owner |
| 4 | Payroll statutory components (PF, ESI, PT, TDS) vary by state/year | Wrong payroll | Rule tables with effective dates; no hard-coded rates; needs accountant review before GA |
| 5 | Thermal/ESC-POS printer variance | Print defects | Printer profiles + test print; local print connector optional; support matrix lists only tested devices |
| 6 | Docker not available in dev environment | Compose/Dockerfiles unverified here | Verify in CI runner (GitHub Actions) before first deployment |
| 7 | Tenant isolation depends on the API connecting as the restricted role | A superuser or table-owner connection silently bypasses row-level security | `DATABASE_URL` is the `gdf_app` role (`NOSUPERUSER NOBYPASSRLS`); the owner URL is given only to the migration job; tests run as the app role (doc 20 §3) |
| 8 | Trademark "GoDevsFlow" pending | Rename later | Product name lives in one config constant + design tokens |
| 9 | Healthcare/pharmacy data sensitivity & regulation | Compliance claims | Stricter permission class `sensitive`, no certification claims |
| 10 | WhatsApp Business API provider not chosen | Notifications channel | Adapter interface; provider choice needed (Meta Cloud API vs BSP) |
| 11 | Cloud provider not chosen | Deployment | Provider-agnostic containers + env config |
| 12 | Baseline migration not yet generated; Mongoose code and some `_id`-based tests still in the repository | `pnpm db:migrate`, the compose `migrate` service and the CI drift check have nothing to apply; test files that still use `_id` or Mongoose need converting before they can pass on PostgreSQL | Tracked in doc 08, "Data layer: PostgreSQL" |
| 13 | Connection limits under several API instances | Exhausted `max_connections` | `DATABASE_POOL_MAX` per process (default 20); keep instances × pool under the server limit or use PgBouncer in transaction mode (doc 10) |
