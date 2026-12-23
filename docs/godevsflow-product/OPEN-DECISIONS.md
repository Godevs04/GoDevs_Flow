# Open decisions

What has been decided, and what remains. Each recommendation is advice.

## Decided on 23 December 2026

| # | Decision | Outcome |
|---|---|---|
| 1 | What an industry brings into Starter | Every plan includes one industry pack with the minimum it needs to operate, even when that is a basic version of another module (a supermarket on Starter gets basic purchasing and supplier records). Advanced workflows stay in higher plans |
| 2 | Plans on sale at launch | Starter and Growth. Enterprise by enquiry. Professional stays out of public sale until its features and entitlements are built and tested |
| 3 | Subscription payment in the iPhone app | Launch showing plan information without purchase or upgrade buttons. Apple's current rules for this business model and each storefront must be checked before release; hiding the button is not assumed to be enough |
| 4 | Web-only screens | TeamGoDevs console, marketing website and drag-and-drop builders. The app shows and uses what the builders produce |
| 5 | Launch industries | Retail and boutique, small supermarket and grocery, electronics and appliances: launch-critical, in P1. Not marketed until templates, onboarding, workflows, permissions, reports and entitlements are ready |
| 9 | Cash refunds | Refused unless the person has an open cash shift at that branch |
| 10 | Correcting a bill after its GST month has ended | Credit note only; the bill cannot be voided |
| 11 | GST on expenses | Shown separately and not claimed, until an accountant approves which expenses qualify and that is set up |
| 28 | Old dues collected in cash | Counted in the collector's open drawer and its reconciliation |
| 29 | Cancelling receipts and supplier payments | Owner only, with a reason, by reversal entries. Goods receipts follow the same rule |
| 30 | Cash job advances and hotel deposits | Counted in the open drawer when received in cash, linked to the customer and the job or booking. Kept as the customer's advance, not revenue |
| 31 | Cash shifts on the phone | Opened, closed and corrected in the app, with the server's figures |
| 11c | GST on expenses until the accountant answers | Shown separately, not claimed, and left in account 1300 as today. Nothing changes before 11a and 11b are confirmed |
| 16, 36 | Changing the industry | Free during the trial, then one free change every 12 months. More by a setting: never, when TeamGoDevs allows it (today), or always. The owner sees what changes and confirms; no record is deleted |
| 35 | Pilots | One or two real shops for each launch industry. None is marketed before its pilot is completed with evidence |
| 37 | Selling above MRP | Refused by the server everywhere, for everyone. Goods not legally under an MRP are marked so on the item |
| 38 | Existing businesses and new setup | Nothing is applied until they press Apply setup. A changed role is altered only if ticked, and only gains permissions |
| 39 | Supplier claims | A record only: no effect on stock or money |
| | Domain, support email, gateway | `godevsflow.com`, `hi@godevsflow.com` (since 24 December 2026), Razorpay |

## Accounts and services only you can provide

| # | Item | Blocks |
|---|---|---|
| 6 | Domain `godevsflow.com`, unregistered when last checked on 24 December 2026 | Everything public, all email |
| 7 | Email sending service | Password reset, invitations, billing messages |
| 8 | Razorpay business account | Online payment |

Also needed: hosting server, off-site backup storage, error-monitoring account, Apple, Google and Expo accounts (see `docs/release`).

## Money rules, with an accountant

| # | Decision | Recommendation | Today |
|---|---|---|---|
| 11a | Which kinds of expense qualify for input credit | Accountant's written list, then a setting | None is claimed |
| 11b | Where unclaimed GST on expenses sits in the books | Accountant to confirm: an asset until claimed, or part of the cost | An asset, account 1300 |
| 12 | How long to keep records after a business closes | Confirm the legal period, then keep only what the law needs | Not built |
| 32 | Advances held from customers: a liability account of their own, or a credit on the customer's account? | Accountant to confirm | A credit within account 1100, so total receivables are shown net of advances |
| 33 | GST on advances taken for services | Accountant to confirm when it is due | Charged on the final bill only |
| 34 | Trade-in value for an old appliance on a new bill | Accountant to confirm GST and valuation before it is built | Not built |
| 40 | GST when goods of different rates are sold together at one price, or one is free with the other | Accountant to confirm | Refused: such an offer needs items with one GST rate |

## Product, launch industries

| # | Decision | Recommendation | Today |
|---|---|---|---|
| 41 | Names of the pilot shops | One or two of each launch industry | None named; built and tested with sample data only |
| 42 | A charge for further changes of industry | Not now | Allowed or refused, never charged |

## Commercial

| # | Decision | Notes |
|---|---|---|
| 13 | Prices of plans, industries and add-ons | The seed prices are examples |
| 14 | Limits and allowances per plan | Needs AI, message and storage costs |
| 15 | Refund and cancellation policy | Needed by the gateway and the terms |
| 17 | Grace period | One value; 7 days today |

## Support

| # | Decision | Notes |
|---|---|---|
| 18 | Support phone number | Stays hidden until entered in settings |
| 19 | Support hours and who answers | Live chat shows "online" only when someone is |
| 20 | Response times by plan | Do not publish until staffed |

## Later phases

| # | Decision | Needed for |
|---|---|---|
| 21 | GST service provider for e-invoice and e-way bill | P2 |
| 22 | AI provider, what data it may see, customer consent | P3 |
| 23 | SMS and WhatsApp providers | P2 |
| 24 | Languages after English | P3 |
| 25 | First country after India | P4 |
| 26 | White-label terms | P4 |

## Before anything is pushed

| # | Decision | Notes |
|---|---|---|
| 27 | GitHub repository | **Decided: make it private before any push.** Still public on 23 December 2026. Only the account `Godevs04` can change it. The history was searched for secret files and keys; none were found |
