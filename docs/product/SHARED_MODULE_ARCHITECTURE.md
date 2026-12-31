# Shared modules: how a function is built once and used by every trade

State of 31 December 2026. For developers. Details of the whole system: [architecture](../01-system-architecture.md) and [data layer](../20-postgresql-data-layer.md).

## The rule

**One program, one database layout, one set of books. A trade is a setup, not a copy.**

| A trade may bring | Where | Example |
|---|---|---|
| Words | `packages/shared/src/industry/index.ts` | "Style" in place of "Product" |
| Questions at sign-up | `industry/questions.ts` | "Do you sell to other shops?" |
| Details of an item | `industry/details.ts` | Shoe type, shelf life |
| Switched-on modules and reports | `industry/index.ts` | Dealers for shoes |
| Its own module | `apps/api/src/modules/<trade>` | Kitchen tickets |

A trade may **not** bring its own bill, stock table, payment, journal or GST calculation.

## Which level does a new function belong to?

1. Would three or more trades use it? **Shared module.** Example: salesperson on the bill.
2. Same function, other words or values? **Setup of the trade.** Example: size systems.
3. A step that other trades do not know? **Module of the trade**, which calls the shared ones. Example: table and kitchen ticket.
4. One customer only? **Own fields, forms or approval steps**, which every business can add by itself. No code.

## The parts everybody shares

| Part | Where | Promise |
|---|---|---|
| Money and quantities | `packages/shared/src/money` | Whole paise and thousandths of a unit. No decimals |
| GST | `packages/shared/src/billing` | Same result on server, website and phone |
| Stock movement | `apps/api/src/modules/inventory/stock.service.ts` | Every change is an entry that stays. Nobody writes a stock figure directly |
| Average cost | `inventory` | One rule for each movement; the report and the books agree |
| Posting | `apps/api/src/modules/accounting` | Debit equals credit, or nothing is saved |
| Bill numbers | `sales/numbering.ts` | No gap, no double, for each branch and year |
| Rights | `packages/shared/src/permissions` | Module, plan, role, branch, in this order, on every request |
| Separation of businesses | `apps/api/src/db`, `prisma/rls.sql` | In the code and again in the database |
| Repeated requests | `Idempotency-Key` | A bill sent twice is saved once |
| Lists | `apps/api/src/lib/list.ts` | Pages, with a limit |
| Files | `documents`, storage behind an S3 interface (Sevalla R2) | Never on the server's disk |
| Background work | `apps/api/src/lib/jobs` | A stopped job ends with a reason |

## What each module must deliver

| Surface | Duty |
|---|---|
| Server | Checked input, right, plan, branch, change history |
| Database | Tables with the business in the key, rule for the separation, migration that only adds |
| Website | Works at 375 pixels, by keyboard, with empty, loading and error states |
| Phone app | The same function, or a written decision why not. Every web function also goes into the phone app |
| Books and stock | Written expectation before coding: which accounts, which movement, what a cancellation does |
| Papers | User guide, tracker, module report |

## What the programme asks and this base lacks

| Missing in the base | Needed by | Tracker |
|---|---|---|
| Second look before a correction, discount or expense | Stock, sales, purchasing | USR-06, DOC-03 |
| Due date on a bill | Ageing, reminders, dealers | CRM-05, ACC-07 |
| Salesperson, target, commission as one shared part | Shops, wholesale, salon | POS-29, IND-11 |
| Messages to customers, with consent | Bills, dues, birthdays | CRM-08, POS-36 |
| Import with preview for any list | Customers, dues, prices | INT-10, ITM-10, ITM-11 |
| Excel and PDF for any report | Reports, mail in the evening | RPT-13, RPT-14 |
| Extra cost on a receipt | True cost | BUY-12 |
| Layer above the business | Several companies | ORG-12 |

**Advice:** build these once, before the trades that need them. Each of them closes several rows of the tracker.
