# Plans, and customers who are on Growth already

For the owner. Decided on 27 December 2026. **On live nothing has changed yet:** Starter and Growth are on sale there as before, and Professional is not published.

## What is sold

| | Starter | Growth | Professional | Enterprise |
|---|---|---|---|---|
| A month / a year | ₹999 / ₹9,990 | ₹1,999 / ₹19,990 | ₹3,999 / ₹39,990 | By agreement |
| Users, branches, stock locations | 3, 1, 2 | 15, 5, 10 | 30, 10, 20 | By agreement |
| How to get it | Sign up, 14-day trial | Sign up, 14-day trial | Sign up, 14-day trial | Contact sales. No price, no checkout |
| Phone app | No | Yes | Yes | Yes |
| Payroll, projects | No | **New** | Yes | Yes |
| Price list with one price for each item | No | **New** | Yes | Yes |
| Sales orders, kept stock, delivery in parts | No | **New** | Yes | Yes |
| Advanced wholesale ([what it is](02-ADVANCED-WHOLESALE.md)) | No | No | **New** | Yes |
| Public API, keys, webhooks | No | No | Yes | Yes |

**Not advertised, because it is not built:** own reports and dashboards ("advanced analytics"), advanced automation, portals, AI, SMS and own branding. The server refuses to put them into any plan. The seven dealer reports are a part of advanced wholesale and are built.

## Where the prices come from

The plan record in the database is the only source. The pricing page, sign-up, the subscription page and the upgrade window read it from the server. The website has no price list of its own.

- Professional shows up on the website by itself once you publish it, and disappears when you take it off sale.
- A line such as "Price lists" is shown for Growth only if the published plan really contains it. The page cannot promise something before live has it.

## Customers who are on Growth already

They get price lists, dealer prices, sales orders and part delivery without paying more.

| Step in the console | What happens to them |
|---|---|
| 1. Add the functions to the Growth plan | Nothing. Each subscription keeps its own copy of what was agreed |
| 2. Press **Give additions** on Growth | The new functions are added to every Growth subscription. Price, period, renewal date and limits stay |
| 3. The customer switches the module on | Under Modules. Their menu does not change by itself |

Tested with a customer who had agreed on ₹2,499: after both steps the same price, no new bill, and the renewal again at ₹2,499. A new customer paid ₹1,999 and had the functions at once. No customer is treated by name in the code.

**Two things to know before you press it**

1. Growth now also contains **payroll and projects**. Present Growth customers can then switch these on too. Your text named only the dealer functions for them. Giving both is simpler and friendlier; leaving them out needs a change before the release.
2. If a Growth customer pays for payroll, projects or wholesale as an add-on, that charge ends at the next renewal, because the plan then contains it. **On live this concerns nine Growth subscriptions, all of them demo businesses** (seen on 27 December 2026 in a copy of live): eight pay for payroll, one for payroll and wholesale. The price of the plan itself stays.

## Going up and down

| Change | What happens |
|---|---|
| Growth to Professional | After the payment is confirmed. Dealer functions open at once |
| Professional to Growth | At the end of the paid period. Classes, prices by quantity, category discounts and smallest orders stop counting. They stay stored and count again with Professional |
| Growth to Starter | Waits while sales orders are open |

## On live, after your yes

1. Growth: add the switches "Price lists" and "Sales orders" and the modules payroll, projects and wholesale.
2. Professional: make the plan from `apps/api/setup/catalogue.example.json`, check it, then publish it.
3. Growth: **Give additions**.
4. Look at the pricing page, sign-up and the subscription page.

This changes records on the live database. It comes after the migration and the merge, and it needs its own yes.
