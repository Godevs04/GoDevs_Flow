# Plan and entitlement audit

Checked on 24 December 2026 by reading the source in the working tree, which has uncommitted changes. No test was run, no server was started and no database was opened. Tests are cited for what they assert, not as a result.

Other people were changing the billing code on the same day. Its line numbers are those of 10:25 on 24 December, so function names are given too.

> **Changed since:** on 25 December 2026 the prices were decided (₹999 and ₹1,999 a month) and the public API and webhooks were released: [what is ready](../saas-packaging/PROFESSIONAL_AND_ENTERPRISE_READINESS.md).

## In short

- Only **Starter and Growth** can be bought alone. Professional and Enterprise are not offered by the product.
- The server really enforces four differences between Starter and Growth: **phone app, purchase orders, approval workflows, and the modules** (accounting, people, documents).
- **The phone app is in no store.** Growth has the right to use it, but nobody can download it yet.
- **Public API and webhooks are built and tested, but not approved for sale.**
- **Not built:** advanced reports, advanced automation, customer and supplier portals, AI, a second industry as a plan feature, priority support.
- Prices and limits are unapproved drafts. This audit gives no number as a promise.
- The current page has claims to correct. See [question 9](#9-does-the-current-page-contradict-the-code).

### Words used

| Word | Meaning |
|---|---|
| Implemented | Works in the code today |
| Partly | Some of it works; the cell says what is missing |
| Not on sale | Built, but the server refuses to publish it |
| Planned | Not built. It cannot be switched on for anyone |
| Arrangement | A promise between people. No code does it |

### Files named often

| Short name | File |
|---|---|
| ENT | `packages/shared/src/entitlements/index.ts` |
| AUTH | `apps/api/src/middleware/auth.ts` |
| BILL | `apps/api/src/modules/platform/billing.service.ts` |
| CATALOG | `packages/shared/src/modules/catalog.ts` |
| SEED | `apps/api/src/scripts/seed.ts` |
| PAGE | `apps/web/src/home/LandingPage.tsx` |

## How a plan is enforced

1. The features of a plan are stored in the database. A subscription keeps its own copy (`apps/api/src/modules/platform/plans.ts:8-10`).
2. On every request the server adds up plan, add-ons and agreed exceptions (`apps/api/src/lib/entitlements.ts:19-32`, AUTH:67-82). No code compares plan names.
3. "Planned" features are ignored even if a plan names them (ENT:113), and cannot be saved in a plan (ENT:83).
4. "Preview" features (API, webhooks) stop a plan or add-on from being published (`platform.routes.ts:377-382`, `catalogue.routes.ts:65-72`).
5. The website receives only plans that are active, published and self-service (`plans.ts:5`, `public.routes.ts:18`).

The approved packaging is in ENT:140-147. A super admin can change a plan in the console, so **the live plan decides**. The live plans were not read.

Professional has approved contents in ENT:141, but neither the setup command nor the demo data creates the plan (`setup.service.ts:16`, SEED:70-87). Enterprise exists in the demo data only, with `selfService: false` (SEED:85). Its price, 30-day trial and limits there are demo values.

## Row by row

### 1. Web application

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Implemented | Implemented | Implemented, plan not on sale | Implemented, by contract |

- **Enforced?** No difference between plans.
- **Evidence:** `apps/api/src/app.ts:107-140`. The core module is always on (CATALOG:35-43).
- **Website:** "Included" in all four.

### 2. Mobile app

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Refused | Right implemented; **app not released** | Same as Growth, not on sale | Same as Growth, by contract |

- **Enforced?** **Yes, by the server** (AUTH:93-100; live connection `apps/api/src/realtime.ts:41`).
- **Evidence:** ENT:33, 140, 143. Tests `apps/api/test/p5-entitlements.test.ts:64-115`.
- **Not in a store:** `docs/release/README.md:3` and `17-RELEASE-APPROVAL.md:3`. A lookup of the app identifier on 24 December 2026 found nothing in the Indian App Store or on Google Play.
- **Website:** Starter "Not included". Growth "Included when the app is released". No store badge, no "download".

### 3. Core ERP

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Implemented, smaller set | Implemented, wider set | Same modules as Growth is the intention; no plan exists | Agreed per contract |

| Part | Starter | Growth | Enforced by |
|---|---|---|---|
| Items, customers, stock, billing | Yes | Yes | Module (AUTH:117-124) |
| Suppliers, receiving, returns, payments | Yes | Yes | Module |
| Purchase orders | **No** | Yes | Feature (ENT:34, AUTH:125-128); test `p1-industries.test.ts:100` |
| Money screen, expenses, dues, GST totals | Yes | Yes | `packages/shared/src/permissions/evaluate.ts:36-45` |
| Journals, statements, bank matching, assets, year close | **No** | Yes | Module; test `p0-starter-accounts.test.ts:67` |
| Employees, attendance, leave | **No** | Yes | Module |
| Documents | **No**, except photos of supplier bills | Yes | Module; `receipt-files.routes.ts:55-76` |
| Payroll, projects | No | **No**, add-on | Module |

- **Evidence for the contents:** SEED:74, 79 and `apps/api/setup/catalogue.example.json` agree. The live plan decides.
- **Do not write "Full"** for Growth. Payroll and projects are not in it.
- **Website:** Starter "Billing, stock, customers and purchases". Growth "Adds purchase orders, accounts, staff and documents".

### 4. Industry pack

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Built for three trades; held back from the website | Same | More than one: planned | Extra packs can be given by hand; "custom" is an arrangement |

- **Enforced?** The first pack is in **every** plan, so it is no difference (`packages/shared/src/industry/index.ts:82`; test `p1-industries.test.ts:44`).
- **Held back:** `INDUSTRY_PACKS_READY = false` (`packages/shared/src/billing/plans.ts:6`) hides packs from the public list (`public.routes.ts:30`).
- **Inconsistent:** inside the app the pack is already switched on at sign-up when it is published (`onboarding.service.ts:71-73`), and other published packs can be bought there. `GET /marketplace` does not look at that flag (`tenant-billing.routes.ts:254-289`), nor does the quote check the trade (`marketplaceQuote`, BILL:805-838). So "one industry" is **not a limit the server keeps**.
- **Website:** Starter and Growth "One trade setup, in preparation". Name no trade as available.

### 5. Advanced reports

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Standard reports | Standard reports plus financial statements | Planned | Planned |

- "Advanced analytics" is planned (ENT:48). There is no "advanced" level.
- **Enforced?** Only through the accounting module. See [question 8](#8-which-reports-and-automation-really-differ).
- **Website:** Starter "Standard reports". Growth "Standard reports and financial statements". Professional and Enterprise "Planned".

### 6. Public API

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Refused | Refused | **Not on sale** (built) | **Not on sale**; can be given by contract |

- **Enforced?** **Yes** (`public-api.routes.ts:71`, `integrations.routes.ts:46`). Test `p5-public-api.test.ts:35`.
- **What it is:** 8 addresses (`packages/shared/src/entitlements/public-api.ts:19-28`). It reads customers, items, stock, bills and payments. It writes **one** thing: a new customer.
- **Website:** "Not included" for Starter and Growth. "Planned" for Professional. "Talk to us" for Enterprise.

### 7. Webhooks

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Refused | Refused | **Not on sale** (built) | **Not on sale**; no custom limit |

- **Enforced?** **Yes** (`integrations.routes.ts:118`, `webhooks.service.ts:30, 49`).
- **"Custom limits" is not true.** 10 addresses and 20 keys are fixed for everyone (`integrations.routes.ts:25-26`). Only the monthly API requests can differ by customer.
- **Website:** as for the API. Do not write "custom limits".

### 8. Automation

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Implemented: alerts and tasks | Implemented: plus approvals | Advanced: planned | Custom: arrangement |

- **Enforced?** **Yes, for approvals only** (`config.service.ts:45-48`; test `p5-entitlements.test.ts:514`).
- **Approvals hold two things:** purchase orders and leave. Bills, voided bills, low stock and expenses cannot be held (`packages/shared/src/customization/index.ts:325-349`, check in `workflowConfigSchema`).
- **Wrong text in the product:** ENT:35 says approvals also cover "discounts". The public catalogue sends this sentence to the website (`public.routes.ts:40`). **Do not show it.**
- **Website:** Starter "Alerts and tasks". Growth "Alerts, tasks and approvals for purchase orders and leave". Professional "Planned". Enterprise "Talk to us".

### 9. Customer and supplier portals

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Planned | Planned | Planned | Planned |

- **Evidence:** ENT:49-50. No portal code was found in the API, web, phone or shared code.
- The online shop module has a public shop and an order page behind a private link (`storefront.routes.ts:83-283`). That is an industry module, not a portal.
- **Website:** "Not included" for Starter and Growth. "Planned" for the others. **"Limited/optional" for Growth would be false.**

### 10. AI

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Planned | Planned | Planned | Planned |

- **Evidence:** ENT:52-53. A search of the API, web, phone and shared code found no AI service, no text recognition and no forecast.
- Photos of supplier bills are **stored, not read**.
- **Website:** "Not available yet" for all. **"Limited/add-on" and "Usage-based" would be false.** Leaving the row out is safest.

### 11. Dedicated database

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| No | No | No | Arrangement, done by hand; no switch |

- See [question 5](#5-dedicated-deployment-and-database).
- **Website:** "Not included" for three. Enterprise "Can be discussed". Do not write "Included".

### 12. Custom integrations

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| None | None; **no add-on exists** | None beyond the API | Arrangement |

- No ready connection to another product was found (no Tally, Zoho or Shopify).
- **Website:** "Not included" for Starter and Growth. "Planned" for Professional. "Talk to us" for Enterprise.

### 13. Priority support

| Starter | Growth | Professional | Enterprise |
|---|---|---|---|
| Email | Email | Planned | Arrangement; no SLA exists |

- **Evidence:** ENT:57 is planned. No ticket or response-time code for customer support was found.
- What exists: an email address, and view-only access for our staff that the owner allows for up to 72 hours (`support-access.ts:13`, `tenant-billing.routes.ts:325-344`).
- **The mailbox cannot work yet.** `godevsflow.com` was not registered on 24 December 2026 (registry answer: no match).
- **Website:** "Email support" for Starter and Growth once the mailbox works. "Planned" for Professional. "Talk to us" for Enterprise.

## Questions for the FAQ

### 1. Moving from Starter to a larger plan

| Situation | When the new plan starts | Evidence |
|---|---|---|
| Trial, trying the other plan | At once, free. The trial end does not move | `quotePlanChange`, BILL:542-544 |
| Trial, subscribing | When TeamGoDevs has confirmed the payment. The trial goes on unchanged until then | `changePlan`, BILL:662-676; `confirmPayment`, BILL:1160; test `p5-payment-first.test.ts:63` |
| Paid Starter to Growth, same billing period | When the payment is confirmed. The customer pays the difference for the days left; days of waiting come back as credit | BILL:563-567; `startPaidChange`, BILL:725; test line 119 |
| Monthly to yearly | A new period starts when the payment is confirmed, less the unused value | BILL:573-581 |

- Payment is by bank transfer or UPI and confirmed by hand. Card payment refuses (`payment-adapters.ts:41-52`).
- Saying "I have paid" starts nothing. Only the confirmation does.
- **If the trial ends while the payment is being checked, access pauses** until it is confirmed (`apps/api/src/lib/subscription.ts:19`; test line 92). Customers should pay a few days early.
- Trial days left are not added to the paid period (BILL:546-548).
- The invoice for the present period must be paid first, and a larger plan cannot be asked for in the last 24 hours of a period (BILL:536-540, 568-571).
- Data stays. Nothing is entered again.

### 2. Limits and moving down

| What | At the limit | Evidence |
|---|---|---|
| Users, branches, stock locations | **Refused:** one more cannot be added or switched on again. Everything existing goes on | `core/limits.ts:17-24`; `users.routes.ts:78, 125`; `org.routes.ts:61, 78, 101` |
| File storage | **Refused if an amount is set.** The approved packaging sets none, so it is only counted | `documents/room.ts:13-20`; ENT:140, 143 |
| Photos of supplier bills | **Refused** at 6 a receipt and 5 MB each. Without the Documents module also at 2 GB in total (server defaults) | `config.ts:65-67`; `receipt-files.routes.ts:55-76` |
| Workflow runs, emails, WhatsApp messages | **Only counted.** No code refuses them, even with an amount set | ENT:43-45 (`atLimit: 'tell'`); `workflow.service.ts:107`; `notify.service.ts:125` |
| API requests a month | Refused if an amount is set | `public-api.routes.ts:40-48, 86-93` |

"Unlimited" is today's setting, not an approved promise. Do not print it for storage or messages.

**Moving down**

- It happens **at once** when nothing is to be paid. The unused difference becomes credit on later invoices, not a refund (BILL:567, 678).
- It is **refused until the business fits** (`planConflicts`, BILL:311-337): too many users, branches or stock locations; open purchase orders; approval workflows switched on; modules in use that the plan lacks.
- Nothing is deleted. The phone app closes with the next request (test `p5-entitlements.test.ts:97`).
- **Small fault:** the message says to deactivate a module "or buy it as an add-on first" (BILL:334). The shop refuses a module the business already has (BILL:813-816). The customer must switch it off, move down, then buy it.

### 3. Add-ons on Starter and Growth

There are two kinds.

| Kind | Exists today | How |
|---|---|---|
| **Modules** | Yes: any published module the plan lacks | In the web app under Modules. The exact price is shown, an invoice follows, and it starts after the payment is confirmed (`tenant-billing.routes.ts:300`, BILL:876-918) |
| **Extra capacity or a feature** (more users, purchase orders) | The machinery works. No add-on is defined in the repository | Only after the subscription has started, not in the trial (`addonQuote`, BILL:931) |

- With the example catalogue, **Starter** can add accounting, people and documents.
- With the example catalogue, **Growth** has nothing left to add except other trades' packs. The demo data also publishes payroll and projects. **The published list in the console decides.**
- A module brings what it needs into the same order. Payroll on Starter also buys people and accounting (test `saas-billing.test.ts:351-361`). A price "on its own" is then too low.
- **A module can be bought during the trial, at a high price for those days.** The month's price is spread over the 14 trial days, so on day one it is a whole month's price (BILL:825-832). When the customer subscribes, the unused trial days come back as credit (BILL:554-555; test `p5-payment-first.test.ts:269`). The trial days already used still cost about twice the normal daily price.

### 4. The trial

| Question | Answer | Evidence |
|---|---|---|
| Both plans? | Yes, the one chosen at sign-up. Without a choice: Growth | `onboarding.service.ts:11, 26` |
| What is in it? | Exactly that plan: its modules, features and limits. **Not** other modules | `onboarding.service.ts:63-73` |
| Card? | No. The form does not ask | `auth-pages.tsx:159-250` |
| Length | **Set for each plan**, 0 to 90 days. 14 in the example catalogue and the demo data. Not fixed in code | `packages/shared/src/schemas/index.ts:170` |
| At the end | Sign-in and the subscription page work. Modules close, so records **cannot be opened** until payment is confirmed. The end of a trial deletes nothing | `lib/subscription.ts:19`; AUTH:79 |

The page should read the days from the public catalogue, as it does now.

### 5. Dedicated deployment and database

- **No feature.** ENT:55 is planned.
- `DEPLOYMENT_MODE=dedicated` is a setting that only appears in the start-up log (`apps/api/src/server.ts:21`). It changes nothing.
- The console keeps a **list** of dedicated installations: address, region and version (`platform-ops.routes.ts:256-387`). It says itself that the rollout happens elsewhere (line 366).
- The same software could be installed separately by hand. Container files exist, but `docs/10-deployment.md` says they have never been run.
- So it is a service TeamGoDevs could agree to. It is not something a customer can choose.

### 6. Connecting other applications

| Today | Starter | Growth |
|---|---|---|
| Item list from a CSV file | Yes | Yes |
| Reports as CSV files | Yes | Yes |
| Financial statements as CSV | No | Yes |
| Bank statement import | No | Yes |
| Email and WhatsApp **notices to the team** | Built; needs our accounts to be set up | Same |
| Messages to customers through these channels | No: only users receive them | No |
| Public API, webhooks | No | No |

Evidence: `catalog.routes.ts:322`; `reports.routes.ts:215-225`; `jobs/exports.ts:30-41`; `books.routes.ts:215`; `delivery.adapters.ts:1-24`; `notify.service.ts:36-44`.

- Without our accounts, email and WhatsApp are marked "skipped: not configured". Whether production has them could not be checked.
- **Professional** would add the API and webhooks of rows 6 and 7. They are built, not on sale.

### 7. The phone app

- **Not published.** It cannot be downloaded. The website must not suggest it.
- Android has never been compiled, and no real phone has been used, says `docs/release/README.md:15`.
- **How Starter is refused:** the session remembers that it was opened in the phone app. Each business request then gets error 403 `PLAN_REQUIRED` (AUTH:93-100). Pretending to be the web does not help (test `p5-entitlements.test.ts:71-76`). Signing in, the reason and account deletion stay open (`lib/entitlements.ts:35`).
- Starter works in the browser of a phone, because that is the web application.

### 8. Which reports and automation really differ

**Reports**

| Report | Starter | Growth |
|---|---|---|
| Sales, item sales, collections, cashiers, purchases, stock value, receivables, branches | Yes | Yes |
| Categories, brands, busy hours, offers, slow stock, size gaps, reorder, expiring stock | Yes | Yes |
| Warranty ending | With the electronics module | Same |
| Money in and out, dues, GST totals | Yes | Yes |
| Trial balance, profit and loss, balance sheet, cash flow | **No** | Yes |
| GST summary by rate **with HSN** | **No** | Yes |

Evidence: `reports.routes.ts:215-225`; `trade-reports.ts:146-154`; `statements.ts:11-15, 144`; `accounting.routes.ts:232-233`.

**Automation**

| Step | Starter | Growth |
|---|---|---|
| Notice in the app, by email or WhatsApp | Yes | Yes |
| Give a task to a person | Yes | Yes |
| Hold for approval, and pass on when late | **No** | Yes: purchase orders and leave |

Two triggers (purchase orders, leave) need parts that only Growth has. Custom fields, forms, bill designs and home page are the same in both plans.

### 9. Does the current page contradict the code?

| Where | Text | Finding |
|---|---|---|
| Suite, PAGE:337 | "Try {module} free" on **every** module | **Wrong** for modules in no plan (payroll and projects in the demo data). The trial holds only the plan's modules (`onboarding.service.ts:71`) |
| Suite, PAGE:325 | "On its own ₹… a month" | **Misleading.** A module needs a plan, and may bring others into the order |
| Why, PAGE:522 | "HSN summaries" | **Not on Starter.** The page does not say so |
| Pricing, PAGE:497 | "add any of these to a plan" | True, but the price leaves out modules it needs |
| Industries, PAGE:375, 383 | "not on sale yet", "Coming later" | **The product does more:** a trial in these trades already gets the pack, and published packs can be bought in the app |
| Buying, PAGE:401 | "pay the invoice by UPI or bank transfer" | True. It does not say that the plan starts after the payment is confirmed |
| FAQ trial, PAGE:544 | "your records are kept and paid modules pause" | True. Clearer: records cannot be opened meanwhile. Add: pay before the trial ends |
| FAQ trial, PAGE:79 | Days of the default plan, for "the plan you choose" | Wrong if the two plans ever have different lengths |
| FAQ server, PAGE:549; Enterprise, PAGE:489 | "It can be arranged"; "a server of your own?" | Acceptable as an enquiry. Nothing is ready-made |
| FAQ modules, cancel, branches, payment, PAGE:545-548 | | Agree with the code |
| Terms, `legal.tsx:151` | "continues for the next period once its invoice is paid" | **Differs.** The next period starts at once; the invoice has 7 days, then 7 days of grace, then suspension (`advanceOne`, BILL:1230-1291; defaults in `platform.prisma:40-41`) |
| Terms, `legal.tsx:138` | "modules for particular industries" | Goes further than the home page, which says these are not on sale |
| Privacy, `legal.tsx:67` | "the iOS and Android apps" | Fine as a policy. It is no statement that they can be downloaded |

The page makes no claim about the phone app, API, portals, AI or priority support today.

### The new pricing section, as drafted at 10:25

> Superseded. This describes a draft. What the page says now is in [the implementation report](PRICING_SECTION_IMPLEMENTATION_REPORT.md).

`apps/web/src/home/pricing/content.ts` was being written during this audit. It is not on the page yet. These texts need a change:

| Text in the draft | Why |
|---|---|
| Industry pack: "Included, One pack" on Starter and Growth, also in the Starter card | Same page: "not on sale yet". Say "in preparation", or open the packs (decision 5) |
| Core ERP: "Full" on Growth, Professional and Enterprise | Payroll and projects are not in Growth |
| "Your trial carries on while we check" | Only until its last day. After that, access pauses until the payment is confirmed |
| "Some modules, such as payroll, can be added" | True only if payroll is published. The example catalogue leaves it out |
| "large orders wait for your approval" | Say "large purchase orders". Customer orders and bills cannot be held |
| Public API: "read and add data" | Only customers can be added. All else is read |
| "will come with Professional" | A promise. "Planned for Professional" is safer |
| Advanced reports, Enterprise: "By agreement" | It is not built. "Planned" is right |

## Earlier documents

| Document | Finding |
|---|---|
| `saas-packaging/PLAN_ENTITLEMENT_MATRIX.md` | Agrees. Two rows need care: Starter's "GST summary" is **totals only**, and "one industry pack" is not a limit the server keeps |
| `saas-packaging/OPEN_DECISIONS.md` | Agrees. S1, S2, S6, S7, S8 and S13 are still open |
| `website-content/FEATURE_CLAIMS_VERIFICATION.md` | HSN summary: names the wrong file and leaves out that Starter does not have it. "Server of one's own": the setting it names does nothing |
| `website-content/FAQ_CONTENT.md` | Answer 8 says owners can "set approval rules": **Growth only**. Answer 12 leaves out that the plan starts after payment. Answer 13 says a module can be bought before moving down: it cannot |

## (a) What the website may say

Professional is hidden. If the owner wants the column, mark it "Not on sale yet".

| | Starter | Growth | Professional | Enterprise |
|---|---|---|---|---|
| Web application | Included | Included | Included | Included |
| Mobile app | Not included | Included when the app is released | Included when the app is released | Included when the app is released |
| Core ERP | Billing, stock, customers and purchases | Adds purchase orders, accounts, staff and documents | As Growth | Agreed with you |
| Industry pack | One trade setup, in preparation | One trade setup, in preparation | Planned | Talk to us |
| Advanced reports | Standard reports | Standard reports and financial statements | Planned | Planned |
| Public API | Not included | Not included | Planned | Talk to us |
| Webhooks | Not included | Not included | Planned | Talk to us |
| Automation | Alerts and tasks | Alerts, tasks and approvals for purchase orders and leave | Planned | Talk to us |
| Customer/supplier portals | Not included | Not included | Planned | Planned |
| AI intelligence | Not available yet | Not available yet | Planned | Planned |
| Dedicated database | Not included | Not included | Not included | Can be discussed |
| Custom integrations | Not included | Not included | Planned | Talk to us |
| Priority support | Email support | Email support | Planned | Talk to us |

"Talk to us" is an invitation, not a promise. "Email support" is true only once the mailbox works. For the first row, web access under Professional and Enterprise means "when such a plan is given".

## (b) Where the intended positioning and the product differ

| # | Intended | Product |
|---|---|---|
| 1 | Growth: mobile app included | The right exists. The app is not released |
| 2 | Growth: "Full" core ERP | Payroll and projects are not in it |
| 3 | Growth: "Limited" advanced reports | No advanced level. Growth adds financial statements |
| 4 | Growth: portals "Limited/optional" | Not built |
| 5 | Starter and Growth: AI "add-on" or "usage-based" | Not built |
| 6 | Growth: custom integrations and priority support as options | No such add-on exists |
| 7 | Professional: reports, portals, advanced automation, AI, support | Not built. Today it would add only the API and webhooks to Growth |
| 8 | Professional: API and webhooks "Included" | Built, not approved for sale |
| 9 | Professional: "1+ eligible" industries | Planned as a feature. Yet any published pack can be bought on any plan |
| 10 | One industry on Starter and Growth | In the plan yes; as a limit no. The website says "in preparation" |
| 11 | Enterprise: custom webhook limits | Fixed at 10 addresses |
| 12 | Enterprise: dedicated database "Included" | Work by hand. No feature |
| 13 | Enterprise: contractual SLA | No SLA text and no tool |

## (c) Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| 1 | Prices and limits of both plans | Approve before any number is shown |
| 2 | Show Professional on the page at all? | No, or as "Not on sale yet" without price or button |
| 3 | Mention the phone app before it is released? | Only as "when the app is released" |
| 4 | AI and portal rows | Leave them out until they are built |
| 5 | Trade packs: open or closed? | Make website and app say the same. Today the app already gives and sells them |
| 6 | Approve the API and webhooks for sale? | After the outside check already proposed (S6) |
| 7 | Which modules and extras can be bought on Growth, at what price? | Publish payroll if it is to be sold; the example catalogue leaves it out |
| 8 | Buying modules in the trial | Charge the normal daily price, or do not invite people to buy before they subscribe |
| 9 | Trial ends while a payment is being checked | Consider a short extension once a payment is reported |
| 10 | What Enterprise promises: SLA, own server, integrations | Decide what the team can really deliver, then write it |
| 11 | Terms on renewal | Correct them to match the grace period |
| 12 | Domain and mailbox | Register them before the page names an address |

## Not verified

- The live plans, prices, limits and published modules. Only the code, the demo data and the example catalogue were read.
- Whether tests pass now. None were run.
- Whether production has email or WhatsApp set up.
- The price of a module in the trial was worked out by reading, not by trying it.
- The stores were checked for the identifier `com.godevsflow.app` only.
