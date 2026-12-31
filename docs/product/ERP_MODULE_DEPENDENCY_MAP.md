# How the modules depend on each other

State of 31 December 2026, read from the code (main `5afb748`). For everybody who plans or changes a module.

## The three layers

```
Trades          retail  supermarket  electronics  wholesale  pharmacy  restaurant  salon  manufacturing  …
                   │         │            │           │          │          │         │         │
Daily work      sales and till ── purchasing ── services     hrm ── payroll      projects
                   │    │          │     │                    │         │
Foundation      customers   items ── stock              accounts    documents    core (business, people, rights)
```

- A trade may use everything below it. **Nothing below may need a trade.**
- Every module needs `core`: business, branches, users, rights, change history.
- Sales, purchasing, stock, payroll, projects and trades write to the accounts through one posting function. No module writes journal lines by itself.

## What a customer must have switched on

The program enforces this: a module cannot be switched on without those it needs, nor off while another uses it. Source: `packages/shared/src/modules/catalog.ts` and `dependencies.ts`.

| Module | Needs |
|---|---|
| Items, customers, staff, projects, documents | Nothing |
| Stock | Items |
| Sales and till | Items, stock, customers |
| Purchasing | Items, stock |
| Payroll | Staff, accounts |
| Retail and boutique, electronics, restaurant | Sales |
| Supermarket, pharmacy | Sales, purchasing |
| Wholesale | Sales and what it needs |
| Services | Customers, sales |
| Salon | Services, staff |
| Workshop | Services, stock |
| Manufacturing, agriculture | Stock, purchasing |
| Construction | Projects, stock |
| Online shop | Items, stock, customers, sales |
| Transport | Customers, sales, accounts |

## What the code uses

Counted from the imports between the folders in `apps/api/src/modules`.

| Folder | Used by so many other folders (of 33) |
|---|---|
| `sales` | 29 |
| `accounting` | 17 |
| `catalog` (items) | 17 |
| `inventory` (stock) | 14 |

**What this tells us**

1. **`sales` is the centre.** Nearly every folder uses its functions for bills, numbers and payments. A change there needs the full test run, never a part.
2. **Some folders use each other in both directions:** stock and items, stock and sales, stock and purchasing, accounts and sales, core and platform, staff and payroll. It works today. Shared rules should move down to `packages/shared` or `apps/api/src/lib` when a file is touched anyway, not as a project of its own.
3. **Construction, real estate, agriculture and education use `projects`.** They are not independent of each other.

## If you change this, test that

| Change in | Always test as well |
|---|---|
| Stock movements or average cost | Every purchase, sale, return, count, transfer, factory order; stock value against the books |
| GST rules | Bills, returns, purchases, expenses, quotations, GST summary, phone app |
| Bill numbers | Numbers under load, year change, several branches |
| Posting to the books | All statements, closing of a period, the test with random steps |
| Rights or branches | Separation of businesses and branches, plan limits, phone app |
| Items and sizes | Till, purchase, transfer, labels, online shop, import |
| Sign-in | Website with several tabs, phone app, staff console |
| Plans and modules | Sign-up of every trade, change of trade, switching off |

The tests behind each line are in the [regression matrix](../qa/REGRESSION_TEST_MATRIX.md).

## Order of the work that follows from this

1. **Items, stock, purchasing** before anything that values goods (freight in the cost, stock level per branch).
2. **Due dates and payments (CRM-05, ACC-08)** before ageing, reminders and overdue stops.
3. **GST files (ACC-24)** before matching with GSTR-2B (ACC-26).
4. **Salesperson on the bill (POS-29)** before targets and commission (IND-11).
5. **Dealer orders (IND-08)** before visits, van sales, schemes and claims.
6. **Architecture for several businesses (ORG-12)** before anything that adds up figures over businesses.
