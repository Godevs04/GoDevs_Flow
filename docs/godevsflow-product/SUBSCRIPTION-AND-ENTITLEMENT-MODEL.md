# Subscription and entitlement model

**Built on 24 December 2026.** What works today, and where it differs from this plan, is in [the packaging documents](../saas-packaging/PLAN_ENTITLEMENT_MATRIX.md). Where the two disagree, those are right.

## One service decides

Every question of the form "may this organisation do this?" goes to a single entitlement service in the API. Web, mobile, jobs, public API and AI all use its answer.

Today the rule is spread out: plan modules are granted in three places, limits are checked in four, and grace is defined twice. These move into the service; behaviour customers rely on stays.

| Type | Question | Examples |
|---|---|---|
| Module | Is this area available? | `pos`, `purchasing` |
| Feature | Is this capability on? | full accounting, API access, automation builder |
| Limit | How many at once? | users, branches, warehouses, storage |
| Meter | How much this period? | AI, API calls, automation runs, messages |
| Industry slot | Which experience is included? | one per plan |

**Answer** = plan version + add-ons + TeamGoDevs overrides (each with a reason and end date) − suspension. Computed on the server, cached, and cleared at once when anything changes.

**Rules**

- Limits are checked inside the same transaction as the change, under a lock. This covers create, re-enable, restore and import.
- Going over a limit after a downgrade never deletes or hides data; it stops new additions.
- A meter warns at 80% and 100%. **Billing at the counter is never blocked by a meter.**
- Plans are versioned. Existing customers keep their version until the owner decides otherwise.
- Both apps receive one entitlement summary and show locked features with a reason. The server still refuses.

## Hidden accounting for Starter

Confirmed problem: POS depends on the Accounting module, which Starter lacks.

- The ledger engine becomes a base part of the platform that is always on. It already posts every sale.
- "Accounting" becomes the paid set of screens: journals, chart of accounts, statements, bank reconciliation, assets.
- Starter gets simple money screens: money in and out, expenses, who owes me, whom I owe, and a GST summary.
- On upgrade, the full books are already there from day one.

## Industry slot

The customer picks one industry at signup. Its pack and what the pack needs are included.

**Conflict to resolve (open decision 1).** Several packs depend on modules Starter does not have:

| Pack | Needs, beyond Starter's catalogue, customers, stock and POS |
|---|---|
| Supermarket, wholesale, pharmacy | Purchasing |
| Manufacturing, agriculture | Purchasing |
| Clinics, salon | HR (salon also needs Services) |
| Automobile | Services |
| Construction | Projects |
| Retail, electronics, restaurant, hotel, services, education, real estate, e-commerce, logistics | Nothing further |

Recommendation: the slot brings what the pack needs in a **basic form** through features. For example, a Starter supermarket can record purchases and suppliers, while purchase orders and approvals remain in Growth.

## Plans

No prices or limits are set here. "Now" means built today, after the P0 fixes. A phase means it must be built before it is advertised.

| Capability | Starter | Growth | Professional | Enterprise |
|---|---|---|---|---|
| Sales, invoices, POS | Now | Now | Now | Now |
| Stock | Basic, now | Now | Now | Now |
| Simple money screens | P1 | P1 | P1 | P1 |
| Full accounting | Add-on or none | Now | Now | Now |
| One industry experience | P1 | P1 | P1 | P1 |
| Standard reports | Now | Now | Now | Now |
| Prebuilt workflows | P2 | P2 | P2 | P2 |
| Approvals | None | Now | Now | Now |
| Customer portal | Basic, P2 | P2 | P2 | P2 |
| Supplier portal | None | P2 | P2 | P2 |
| API, webhooks, connectors | None | P2 | Higher limits | Custom |
| Visual automation builder | None | P3 | P3 | P3 |
| Custom reports | None | None | P3 | P3 |
| AI assistant | None | Basic, P3 | Advanced, P3 | Advanced, P3 |
| Smart documents, forecasts | None | None | P3 | P3 |
| Dedicated database and deployment | None | None | None | P4, manual before that |
| Support | Standard | Priority, once staffed | Priority | Agreed SLA, once staffed |

Which plans open for sale at launch is open decision 2. Growth can be sold on what is built; Professional cannot yet.

## Lifecycle

| State | Customer can | Moves on |
|---|---|---|
| Trial, 14 days on every plan | Use the plan fully | Pay, or expires |
| Pending payment | Use the trial if one is running | Verified payment |
| Active | Everything entitled | Renewal due |
| Past due, in grace | Everything, with a notice and pay link | Payment, or grace ends |
| Suspended | View and export; pay | Payment |
| Cancelling | Everything until the period ends | Withdraw, or ends |
| Closed | Export until erasure | Erased |

- **Trial or buy now** is offered at signup and any time after. One trial per verified business.
- **Upgrade:** charge the difference, activate on payment. **Downgrade:** at period end, after showing what will become locked.
- **Add-ons:** same payment rule. Dependencies are found, priced and activated together; this logic exists.
- **Bank transfer:** only for approved customers. TeamGoDevs matches the reference, then activates.
- **Refunds:** customer asks, policy decides, TeamGoDevs approves, gateway refunds, a GST credit note is issued.
- **Failure:** retry, email and in-app notice, then grace, then suspension. Data is kept.
- **Messages:** trial at 7 days, 2 days and end; renewal, success, failure, grace, suspension.

## Payment design

Keep the existing invoice, numbering, proration, locks and duplicate-prevention. Replace the placeholder adapter.

| Concern | Subscription payments | A business's own payments |
|---|---|---|
| Who receives the money | TeamGoDevs | The business |
| Gateway account and keys | TeamGoDevs | The business's own, encrypted |
| Webhook address | Separate | Separate |
| Accounting | Subscription invoices only | The business's ledger |

## Mobile

The phone app shows plan, usage, invoices, trial and grace notices and receipts. **Paying for a subscription inside the iPhone app is limited by Apple's rules** and is open decision 3. Until it is decided, the app neither sells nor links to payment.

## Tests that must exist

Every plan can make its first bill; limits under parallel requests; repeated, late and out-of-order webhooks; paying while a trial ends; upgrade then immediate downgrade; cancelling an order returns its credit; suspension never deletes data.
