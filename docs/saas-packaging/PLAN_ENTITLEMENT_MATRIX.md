# What each plan includes

> **Changed on 27 December 2026:** Professional goes on sale; Growth also gets payroll, projects, price lists and sales orders. See [Plans](../professional-wholesale/01-PLANS.md).

Working today unless marked. "Not built" means no one can be given it, and no plan with it can be saved or published. The source is `packages/shared/src/entitlements/index.ts`.

| Capability | Starter | Growth | Professional | Enterprise (enquiry) |
|---|---|---|---|---|
| Web application | Yes | Yes | Yes | Yes |
| Android and iPhone app | **No, refused by the server** | Yes | Yes | Yes |
| Billing, stock, customers, suppliers | Yes | Yes | Yes | Yes |
| One industry pack with what it needs | Yes | Yes | Yes | Yes |
| Money in and out, expenses, dues, GST summary | Yes | Yes | Yes | Yes |
| Journals, chart of accounts, statements | No (the books are kept in the background) | Yes | Yes | Yes |
| Purchase orders | No | Yes | Yes | Yes |
| Approval workflows | No | Yes | Yes | Yes |
| Staff records and documents | No | Yes | Yes | Yes |
| Payroll, projects | No | Yes | Yes | Yes |
| Price lists, sales orders, delivery in parts | No | Yes | Yes | Yes |
| Advanced wholesale | No | No | Yes | Yes |
| Public API, keys, webhooks | No | No | Yes | Yes |
| More than one industry | No | No | Not built | Not built |
| Advanced analytics, advanced automation | No | No | Not built | Not built |
| Customer and supplier portals | No | No | Not built | Not built |
| AI, reading bills from photos | No | No | Not built | Not built |
| Own database, white label, priority support | No | No | No | Not built |

## Amounts

Users, branches and stock locations have limits in every plan. The numbers in the database are examples and need your decision. File storage, workflow runs, emails and WhatsApp messages are counted and **unlimited** until you set an amount.

## Differences from your matrix

| You asked for | Today |
|---|---|
| Growth: selected advanced reports | All reports of a module come with the module. Choose which are "advanced", then they can become a feature |
| Growth: selected basic automation | Workflows run in every plan; only approval steps need Growth |
| Growth: enhanced customisation | Custom fields, invoice designs and workflows are the same in every plan |
| Professional: portals, advanced analytics and automation | Not built. [What is ready](PROFESSIONAL_AND_ENTERPRISE_READINESS.md) |
