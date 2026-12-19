# Module Dependency Map and Screen Inventory

## Module dependency map

```
core (always on: org, branches, warehouses, users, roles, audit)
 ├── catalog ─────────────┬── inventory ──┬── pos ─────────── restaurant ── (hotel F&B)
 │                        │               │                  retail · supermarket · pharmacy · electronics
 │                        │               ├── purchasing ─── wholesale (also needs crm)
 │                        │               └── manufacturing
 ├── crm ─────────────────┘
 ├── accounting ◄──────── posting rules from pos, purchasing, payroll, inventory valuation
 ├── hrm ── payroll
 ├── projects ── construction
 ├── documents
 └── services ── salon · automobile · healthcare · hotel · education · logistics · real-estate · agriculture · ecommerce
```

Rules: dependencies must be **activated** before a dependant can be activated; deactivating a module that has active dependants is refused with the list of dependants. The authoritative list is `packages/shared/src/modules/catalog.ts`.

## Screen inventory

Legend: ✅ built and tested (status as of 19 Dec 2026; the user guide shows each screen) · ◻ not built yet.

### Platform admin (`/platform-admin`)
| Screen | Layout intent | Status |
|---|---|---|
| Sign in | Compact operator console sign-in, no marketing | ✅ |
| Overview | Real counts: tenants by status, trials ending ≤ 7 days, MRR from active subscriptions (computed) | ✅ |
| Tenants list | Dense table with status/plan filters and search | ✅ |
| Tenant detail | Profile metadata, subscription panel, module grant toggles, suspend/reactivate | ✅ |
| Plans | Editable price table; included modules matrix | ✅ |
| Module catalogue | Lifecycle + pricing per module, dependency chips | ✅ |
| Platform audit log | Filterable event stream | ✅ |
| Releases, support tickets, platform billing, dedicated deployments | | ◻ |

### Customer app (`/app`)
| Screen | Layout intent | Status |
|---|---|---|
| Sign in / Register organisation | Two-step registration (business → owner) | ✅ |
| Home | Setup checklist driven by real state (branches, users, modules) + subscription status | ✅ |
| Branches & warehouses | Master–detail: branch list left, its warehouses right | ✅ |
| Users | Table + side drawer for create/edit, role & branch access | ✅ |
| Roles | Permission matrix grid (resources × actions), grouped by module | ✅ |
| Modules | Catalogue grouped by category with dependency state, activate/deactivate | ✅ |
| Organisation settings | Form (legal name, GSTIN, address, timezone) | ✅ |
| Audit log | Event stream with actor/action filters | ✅ |
| POS billing | Full-height split: item grid/search left, ticket right, keyboard-first | ✅ |
| Products, stock, transfers, adjustments, counts | Dense tables, stock chips | ✅ |
| Purchases (PO, GRN, bills) | Document editor pattern | ✅ |
| Invoice designer | Three-pane: fields tree / paper canvas at true mm scale / properties | ✅ |
| Accounting (CoA, journals, TB, P&L, BS) | Financial tables, right-aligned tabular numerals | ✅ |
| HRM (employees, attendance calendar, leave, payroll) | | ✅ |
| Restaurant floor, KOT, KDS | Table map canvas, kitchen queue columns | ✅ |
| Industry packs | per-pack: all 18 packs (hotel room chart, clinic queue, salon calendar, workshop bays, dispatch board, unit grid, crop timeline, online orders board, …) | ✅ |
| Builders (forms, workflows, dashboards) | | ✅ |
| Reports | | ✅ |
