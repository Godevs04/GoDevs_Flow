# Professional and Enterprise: what is ready

> **Changed on 27 December 2026:** Professional is no longer kept hidden. It has 30 users, 10 branches, 20 stock locations and advanced wholesale. See [Plans](../professional-wholesale/01-PLANS.md). The list of what is not built still holds.

Checked on 25 December 2026 in the code and its tests. For the owner.

## Result

- **Released today:** the public API, API keys and webhooks. A plan with them can now be published.
- **Professional: ₹3,999 a month, ₹39,990 a year, for internal use** (decided 25 December). It stays hidden: not on the website, not at sign-up, not among the upgrades. It cannot be created before its limits are decided.
- **Eleven functions do not exist yet.** The server refuses to switch them on for anyone, so they cannot be sold by mistake.
- **Enterprise stays by agreement.** It has everything that works. Its extras are work by your team, not switches.

## Ready now

| Function | In which plan today | What it does |
|---|---|---|
| Public API and keys | Enterprise | Other systems read customers, items, stock, bills and payments, and add customers. It cannot make bills |
| Webhooks | Enterprise | Tells other systems when something happens, up to 10 addresses |
| API requests a month | Enterprise | Counted. Refused above the amount, if you set one |
| Payroll | Enterprise | Salaries, statutory rules, pay runs and payslips |
| Projects | Enterprise | Projects, tasks, milestones, budgets and timesheets |

**Proposal for Professional:** Growth, plus payroll, projects, the public API and webhooks, with more users and branches. All of it works today.

Before the first customer uses the API: a security check by somebody outside, and one pilot customer. This was recommended before, and releasing the API does not replace it.

## Not built

The order is a proposal. **Size:** M is one area with server, web, phone and tests. L is several areas.

| Order | Function | Size | Needs from you |
|---|---|---|---|
| 1 | Customer portal: customers see their bills, dues and orders | L | What customers may see, and whether they can pay there |
| 2 | Advanced reports: own reports and dashboards | L | Which reports matter most |
| 3 | Advanced automation: schedules, conditions, actions in other systems | L | Examples from real customers |
| 4 | Supplier portal | L | After the customer portal, on the same base |
| 5 | More than one trade in an account | L | After the pilots |
| 6 | SMS | M | A provider with DLT registration. Costs money for each message |
| 7 | Reading bills from photos | M | A provider. Costs money for each page |
| 8 | AI assistant | L | A provider, a budget and the customers' consent |
| 9 | Own branding for a customer | M | A customer who asks for it |
| 10 | Dedicated database and installation | L | A signed Enterprise customer, and paid hosting |
| 11 | Priority support | M | People, and answer times you can keep |

Also not built: the ready-made setups for trades exist, but are not advertised until real pilot shops have used them. Automatic card or UPI payments for renewals do not exist; the customer pays each invoice.

## To put Professional on sale

1. Decide the number of users, branches and stock locations. The price is decided: ₹3,999 a month, ₹39,990 a year.
2. Create the plan in the console under Plans & pricing, with the modules and functions above.
3. Add its card to the website. The page names only the plans you have approved, so this is a small change in the code.
4. Publish it in the console.
