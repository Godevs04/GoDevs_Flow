# Subscription system before this phase

Read from the code on 24 December 2026, before the changes. All nine problems below are now corrected; see the [plan matrix](PLAN_ENTITLEMENT_MATRIX.md).

## Already there, and kept

| Part | Where |
|---|---|
| Plans with prices, trial days, modules, and limits for users, branches and stock locations | `subscription_plans` |
| One subscription per business, with a copy of the limits it was sold with | `subscriptions` |
| Which modules a business has, and why (plan, add-on, trial, by hand) | `module_entitlements` |
| Trial, active, overdue, suspended, cancelled; seven days of grace | `lib/subscription.ts`, `billing.service.ts` |
| Invoices with GST and numbering without gaps, credit, part-period prices, renewal job | `billing.service.ts` |
| Module add-ons, switched on only after a confirmed payment | Marketplace orders |
| Payment by bank transfer or UPI, confirmed by TeamGoDevs | `payment-adapters.ts` |
| Limits checked under a lock, so two requests cannot take the last place | `core/limits.ts` |
| Two-step sign-in and an audit log for TeamGoDevs staff | `staff-mfa.service.ts` |

## Problems

| # | Finding | Effect |
|---|---|---|
| 1 | Plan rules are tied to plan names in code (`starter`, `professional`, `enterprise`) | A new plan cannot be configured without a release |
| 2 | **A new plan is active at once, and every active plan not on a short list of names is shown on the website and open to sign-up** | An internal plan becomes public by itself |
| 3 | **Starter can use the whole phone app** | Against the approved packaging |
| 4 | A session does not record whether it belongs to the phone app | The rule could only be a hidden menu |
| 5 | Add-ons are modules only | No extra users, branches or storage |
| 6 | No usage is counted | No allowances |
| 7 | No public API, keys or webhooks | Professional cannot be sold |
| 8 | At a limit, the customer sees an error without a way forward | Lost upgrades |
| 9 | No exceptions per customer with a reason and an end date | Contracts cannot be represented |

## Not there, and not claimed

Razorpay orders and webhooks, Apple and Google purchases, billing emails, refunds through a gateway, AI, text recognition, SMS, customer and supplier portals.
