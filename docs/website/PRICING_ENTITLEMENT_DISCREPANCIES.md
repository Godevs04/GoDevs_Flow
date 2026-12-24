# Pricing page: what it says and what the product does

Checked on 24 December 2026 by reading the source code at commit `1096a92`. No test was run, no server was started and no database was opened. Where a test is named, it was read, not run.

> **Since this check:** numbers 3 to 8, 10, 12, 13 and 15 are corrected, and 14 in part. The rest is open: 1 and 2 before going live, 9, 11 and 18 as your decisions, and 17 and 20 because they are outside the pricing section. Numbers 16 and 19 were corrected afterwards at the owner's request, in slightly different words. The quotes and line numbers below show the page as it was before. See [the final report](PRICING_PAGE_FINAL_REPORT.md).

## Result

- **The plan differences are right.** The server really refuses Starter the phone app, purchase orders, approvals, accounts, staff records and documents.
- **Professional cannot be bought.** Nothing on the page sells a feature that does not exist.
- **Two things block going live:** plan prices that you have not approved are visible inside the app, and the contact address does not work yet.
- **Five texts can mislead a customer about money or tax** (numbers 3 to 7). They should be corrected now.
- The rest are small corrections.

## Discrepancies

The fourth column rates how serious each one is. Line numbers without a file name are in `apps/web/src/home/pricing/content.ts`.

### Before going live (not a question of wording)

| # | The page says | What is true | Seriousness | What to do | Evidence |
|---|---|---|---|---|---|
| 1 | "Pricing available soon" (line 240) | As soon as Starter and Growth are published, everyone who starts a trial sees their prices, user limits and a Subscribe button under Subscription & billing. The public product list also sends the prices and limits to every browser. The page only hides them. | **High** | Keep the text. Do not publish the plans before you have approved prices and limits. | `SubscriptionPage.tsx`, function `SubscriptionPage`, lines 149-168; `public.routes.ts`, `/public/catalog`, lines 35-38 |
| 2 | "Contact sales", "Email support", "Write to hi@godevsflow.com" (lines 101, 215, 288) | The release papers of 23 December say that the domain is not registered, so mail to this address does not arrive. All Enterprise and Professional buttons depend on it. | **High** | Keep the text. Register the domain and test the mailbox first. | `packages/shared/src/site.ts:3`; `docs/release/README.md:9`; `PlanAction.tsx:17-24` |

### Texts to correct

| # | The page says | What is true | Seriousness | Proposed text | Evidence |
|---|---|---|---|---|---|
| 3 | FAQ, additional modules: "Switching a module off hides it but never deletes its records." (line 282) | True, but **a bought module that is only switched off is still charged at every renewal.** To stop paying, it must be removed under Subscription & billing. | **High** | See text A below | `module.service.ts`, `deactivateModule`, lines 57-63; `billing.service.ts`, `recurringAddons`, lines 403-420, and `setAddonRemoval`, line 788 |
| 4 | Starter card: "GST billing, returns and quotations" (line 55) | In India this reads as "GST returns". The product files none. "Returns" means goods that customers bring back. Starter also has no GST summary by rate and HSN code, only totals. | **High** | "GST billing, quotations and sales returns" | `accounting.routes.ts:233` (GST statement needs accounts); `money-summary.ts:58`; test `p0-starter-accounts.test.ts:67` |
| 5 | FAQ, cancel: "Your plan runs until the end of the period you have paid for…" (line 285) | True, but two things are missing. A plan **renews by itself** and a new invoice comes until the customer cancels. After the end, records are kept but **cannot be opened**. | **Medium** | See text B below | `billing.service.ts`, `advanceOne`, lines 1233-1277; `subscription.ts:18`; `middleware/auth.ts:79` |
| 6 | FAQ, upgrade: "You see the exact amount first and pay only the difference… Growth starts once we have confirmed the payment" (line 277) | Right for a paid plan that stays monthly or stays yearly. **During the trial** the change is free and starts at once. | **Medium** | See text C below | `billing.service.ts`, `quotePlanChange`, lines 543-545 and 564-567; `SubscriptionPage.tsx:291` |
| 7 | "Start free trial" of **Starter** opens the sign-up for Starter | Normally yes. But if the plan list does not load on the sign-up page, the visitor **silently gets Growth**, without a message. | **Medium** | A change in the code, not in the text: send the plan from the link when the list could not be loaded. The server already refuses a plan that is not on sale. | `auth-pages.tsx`, `RegisterPage`, lines 151, 168 and 176; `onboarding.service.ts:11, 26-27` |
| 8 | FAQ, additional modules: "Yes. Modules that are on sale can be ordered inside the app." (line 282) | It depends on the plan. With the launch file in the repository, Starter could add accounts, staff and documents. Growth has them already, so only packs for trades would be left, and this page says those are not on sale. | **Medium** | See text A below | `apps/api/setup/catalogue.example.json`; `marketplaceQuote`, `billing.service.ts:808-826` |
| 9 | Table, Accounts, staff records, documents on Starter: "Not included" (lines 167-169) | Not in the plan, but the app sells them to Starter as add-ons once those modules are published. The page has a sign for "Add-on" and does not use it. | **Medium**, your decision | If you want to sell them to Starter: "Add-on" with "Can be added to Starter". If not: keep the text and do not offer them in the app. | `tenant-billing.routes.ts`, `/marketplace`, lines 254-289; `KIND.addon`, line 117 |
| 10 | Table, Professional: Custom integrations "Planned" (line 203) | Nothing in the product, its feature list or the roadmap plans this for Professional. | **Medium** | "Not included" | `entitlements/index.ts:32-58` has no such feature; `docs/saas-packaging/IMPLEMENTATION_ROADMAP.md` |
| 11 | Table, Professional: Priority support "Planned" (line 215) | It is on the list of planned features, but your own plan table gives it to Professional as "No". | **Low**, your decision | "Email support" | `entitlements/index.ts:57`; `docs/saas-packaging/PLAN_ENTITLEMENT_MATRIX.md:21` |
| 12 | Table, Accounts: "Journals, profit and loss, balance sheet" (line 167) | Also the only place with the GST summary by rate and HSN code. A Starter customer learns nowhere that it is missing. | **Medium** | "Journals, profit and loss, balance sheet, GST summary by HSN code" | `statements.ts:126-151`; `accounting.routes.ts:233` |
| 13 | "What each plan includes today, and what is still to come." (line 254) | Professional has ticks for "Included", but nobody can have that plan today. | **Low** | "What each plan includes, and what is still to come. Professional is not on sale yet." | `setup.service.ts:15-16` |
| 14 | Growth: Core ERP "Full", "Everything in Basic and the four below" (line 162) | Payroll and projects are not in it. Only the small "i" says so. | **Low** | Detail: "Basic and the four below. No payroll or projects." | `seed.ts:79`; `catalogue.example.json` |
| 15 | FAQ, limits: "you can move to a larger plan" (line 281) | There is no larger plan on sale above Growth. | **Low** | Last sentence: "Everyone and everything you already have keeps working. You can move from Starter to Growth, or write to us." | `setup.service.ts:16`; `core/limits.ts`, `assertRoomFor` |

**Text A** (FAQ "Can I buy additional modules?")

> Some, yes. The modules on sale are listed inside the app under Modules, and what is left to add depends on your plan. You see the exact cost before you order, and the module starts once we have confirmed the payment. A module you bought renews with your plan until you remove it under Subscription & billing. Switching it off only hides it. Its records are never deleted.

**Text B** (FAQ "Can I cancel?")

> Yes, under Subscription & billing. Until you cancel, your plan renews by itself and a new invoice comes for each period. After you cancel, it runs until the end of the period you have paid for, and you can change your mind until then. After that your records are kept, but cannot be opened until you subscribe again.

**Text C** (FAQ "Can I start with Starter and upgrade later?")

> Yes. Choose Growth under Subscription & billing. During the trial you can switch at once and free of charge, and the trial ends on the same day as before. On a paid plan you see the exact amount first and pay only the difference for the days left in your period. Growth then starts once we have confirmed the payment. Your records stay where they are.

### Elsewhere on the homepage and in the app

| # | Where and what | What is true | Seriousness | Proposed text | Evidence |
|---|---|---|---|---|---|
| 16 | Top of the page: "Start with billing, and switch on stock, purchases, accounts and staff records when you need them" (`LandingPage.tsx`, function `Hero`) | On Starter, accounts and staff records cannot simply be switched on. They need Growth, or an add-on. | **Medium** | "Start with billing, stock and purchases. Accounts and staff records come with Growth. No spreadsheets in between." | `seed.ts:74, 79`; test `p0-starter-accounts.test.ts:67` |
| 17 | Industries: "GST billing at the counter, with returns and quotations" (`LandingPage.tsx:340`) | Same double meaning as number 4. | **Low** | "GST billing at the counter, with quotations and sales returns" | As number 4 |
| 18 | "Industry packs… are not on sale yet" (`LandingPage.tsx:361`) | Careful and right as a policy. But if the packs are published, the app switches one on at sign-up and sells others. | **Low**, your decision | Keep the text. Leave the packs unpublished until the pilots are done. | `experience.service.ts`, `applyExperience`; `/marketplace` does not look at `INDUSTRY_PACKS_READY` |
| 19 | Terms: "A subscription continues for the next period once its invoice is paid." (`legal.tsx`, `TermsPage`) | The next period starts at once. An unpaid renewal is due in 7 days, then has 7 days of grace, then access pauses. Both are settings. | **Medium** | "A subscription renews by itself until you cancel. Each renewal produces an invoice." | `advanceOne`, `billing.service.ts:1255-1294`; `platform.prisma:40-41` |
| 20 | In the app, a Starter user reads that approvals also hold "discounts" | Only purchase orders and leave can be held. The homepage does not show this sentence. | **Low** | "Send large purchase orders or leave requests to the right person before they go through." | `entitlements/index.ts:35`; `TRIGGERS` in `customization/index.ts`; `ui/plan.tsx:36` |

## Status of every feature by plan

1 Available now · 2 In the plan, not yet released · 3 Planned · 4 Optional add-on · 5 By agreement · 6 Not included

For Professional, **2** also means that the feature works, but the plan itself is not on sale.

| Feature | Starter | Growth | Professional | Enterprise |
|---|---|---|---|---|
| Web application | 1 | 1 | 2 | 5 |
| Android and iPhone app | 6 | 2 | 2 | 2 |
| Billing, stock, customers, suppliers, purchases | 1 | 1 | 2 | 5 |
| Money in and out, expenses, dues, GST totals | 1 | 1 | 2 | 5 |
| Purchase orders | 6 | 1 | 2 | 5 |
| Accounts, profit and loss, balance sheet, GST by HSN | 4 (a) | 1 | 2 | 5 |
| Staff records, attendance, leave | 4 (a) | 1 | 2 | 5 |
| Documents | 4 (a) | 1 | 2 | 5 |
| Payroll, projects | 6 (b) | 6 (b) | 6 (b) | 5 |
| First industry pack | 2 | 2 | 2 | 5 |
| More than one trade | 6 | 6 | 3 | 5 |
| Standard reports | 1 | 1 | 2 | 5 |
| Advanced reports | 6 | 6 | 3 | 3 |
| Alerts and tasks | 1 | 1 | 2 | 5 |
| Approvals for purchase orders and leave | 6 | 1 | 2 | 5 |
| Advanced automation | 6 | 6 | 3 | 5 |
| Public API | 6 | 6 | 2 (c) | 5 (c) |
| Webhooks | 6 | 6 | 2 (c) | 5 (c) |
| Customer and supplier portals | 6 | 6 | 3 | 3 |
| Custom integrations | 6 | 6 | 6 | 5 |
| AI | 6 | 6 | 3 | 3 |
| Dedicated database | 6 | 6 | 6 | 5 |
| Email support | 1 (d) | 1 (d) | 2 | 5 |
| Priority support | 6 | 6 | 3 | 5 |

- (a) The app sells it only if you publish the module. The page says "Not included" (number 9).
- (b) Built, but missing from the launch file. It becomes an add-on if you publish it.
- (c) Built and refused for sale by the server until you approve it.
- (d) Only once the mailbox works (number 2).

## Checked and found right

- **Phone app:** refused on Starter for every business request, even if the app pretends to be a browser. The page never suggests that it can be installed today.
- **Purchase orders, accounts, staff, documents, approvals:** each refused by the server on Starter, not only hidden.
- **What "Basic" covers:** billing, stock, customers, suppliers, purchases, money, expenses, dues, GST totals.
- **API and webhooks:** closed for Starter and Growth. The description is exact: it reads five kinds of records and adds only customers.
- **AI, portals, advanced reports, advanced automation:** not built, and shown as planned or not available.
- **Dedicated database and custom integrations for Enterprise:** offered as a talk, not as a feature.
- **Trial:** 14 days in the launch file and the demo data. The page reads the number from the published plan.
- **No card:** the sign-up form asks for none, and says so.
- **Trial contents and end:** exactly the chosen plan. Records are kept but closed after the last day. No automatic deletion was found.
- **Payment:** UPI or bank transfer, checked by hand, and the trial goes on meanwhile until its last day.
- **Professional:** no button leads to a sign-up, and the server refuses a plan that is not on sale.
- **Enterprise:** the button opens an email to the contact address.
- **Branches:** own stock, own invoice series and own staff access.
- **CSV files and bank statement import:** as described. The import needs Growth.
- **Prices and limits:** none are shown on the page.

## Could not be verified

- The live plans, prices, limits and published modules. Only the code, the demo data and the launch file were read.
- Whether the domain and mailbox work today. This comes from the release papers.
- Whether the app is in a store today. This comes from the release papers, which say that nothing was uploaded.
- Whether bank or UPI details for customers are filled in. If not, the app says that they have not been published.
- Whether email and WhatsApp alerts can be sent. They need your accounts. Alerts inside the app do not.
- What the team can really deliver for Enterprise: own installation, integrations, support.
- Whether the tests pass at the moment.
