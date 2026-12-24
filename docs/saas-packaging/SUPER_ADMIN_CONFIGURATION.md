# TeamGoDevs console

Address: `/platform-admin`. Two-step sign-in is required for everyone.

| Page | Super admin | Operator | Support |
|---|---|---|---|
| Plans: prices, trial, modules, features, limits | Change, publish | See | See |
| Add-ons | Change, publish | See | See |
| Customer: features, use, add-ons, exceptions | Change | See | See |
| Customer: plan and dates by hand, without an invoice | Change | No | No |
| Customer: change of plan with an invoice | Any active plan | Only plans on sale | No |
| Customer: modules | Give, suspend, restore | Suspend, restore | No |
| Upgrades: totals of trials, moves, wishes | See | See | No |

## From idea to sale

1. **New plan** saves a draft. Nobody outside sees it.
2. **Active** lets TeamGoDevs give it to a customer. Still nobody outside sees it.
3. **Publish**, by typing its name, puts it on the website, in sign-up and in the customer's subscription page.
4. **Take off sale** hides it again. Its customers keep it.
5. **Archived** ends it for new customers. Its history stays.

A plan cannot be published if it has a feature not approved for sale, or if it is marked as arranged with TeamGoDevs (Enterprise). A published plan cannot be given such a feature later.

## One customer

- **Plan by hand:** follows the same checks as a change by the customer, for example too many users for the plan. On the same plan, the customer keeps its own copy.
- **Exception:** replaces one feature or limit, with a reason and an optional end date. It ends by itself.
- **Give an add-on:** for contracts. No invoice is made.
- **Correct use:** adds to or subtracts from a month's count.

Each is written to the console's audit log and to the customer's own. A business owner cannot reach any of these addresses; a test checks this.
