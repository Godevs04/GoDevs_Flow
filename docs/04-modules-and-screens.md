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

Legend: ✅ built in Phase 1 · ◻ designed, later phase.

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
| POS billing | Full-height split: item grid/search left, ticket right, keyboard-first | ◻ P2 |
| Products, stock, transfers, adjustments, counts | Dense tables, stock chips | ◻ P2 |
| Purchases (PO, GRN, bills) | Document editor pattern | ◻ P2 |
| Invoice designer | Three-pane: fields tree / paper canvas at true mm scale / properties | ◻ P2 |
| Accounting (CoA, journals, TB, P&L, BS) | Financial tables, right-aligned tabular numerals | ◻ P3 |
| HRM (employees, attendance calendar, leave, payroll) | | ◻ P3 |
| Restaurant floor, KOT, KDS | Table map canvas, kitchen queue columns | ◻ P4 |
| Industry packs | per-pack | ◻ P4 |
| Builders (forms, workflows, dashboards) | | ◻ P5 |
| Reports | | ◻ P6 |
