# 10. Final decisions required

These need the product owner. Each recommendation is advice, not a decision already taken.

## Needed before Phase 1

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | **What Starter includes** | (a) Add Accounting; (b) let POS post to hidden books | (b) with simple accounting screens: the books stay correct and full accounting remains a reason to upgrade |
| 2 | **Industry packs in plans** | (a) Enterprise or add-on, as now; (b) one pack included in every plan; (c) included from Growth | (b): the industry experience is the main selling point, and customers must be able to try it |
| 3 | **When paid access starts** | (a) At once, invoice later, as now; (b) after payment | (b) for card and UPI; keep (a) only for approved bank-transfer customers |
| 4 | **Enterprise databases** | (a) Separate deployment each; (b) one API routed to many databases | (a) first; see report 04 |
| 5 | **First industries** | Any of the 18 | Retail and boutiques, small supermarket, electronics |
| 6 | **Payment gateway** | Razorpay or another | Razorpay, already planned in the code; needs a verified business account |

## Compliance and legal

| # | Decision | Notes |
|---|---|---|
| 7 | GST provider for e-invoice and e-way bill | A commercial contract is needed |
| 8 | Data retention after closure | Erasure is 30 days now. Tax law may require some records to be kept; ask an accountant and a lawyer |
| 9 | Registered company details on the website | The legal pages name only TeamGoDevs |
| 10 | Health data | Whether to sell to clinics and pharmacies at launch |
| 11 | Where data is stored | India only, or other regions for international customers |
| 12 | Independent security test and certifications | Enterprise buyers often ask for ISO 27001 or SOC 2 |

## Commercial

| # | Decision | Notes |
|---|---|---|
| 13 | Prices of the four plans and add-ons | Decided 25 December 2026: Starter ₹999, Growth ₹1,999 a month. Professional and the add-ons have none. Enterprise is by agreement |
| 14 | Limits per plan: users, branches, storage, API, AI, automation | Needs cost estimates for AI, messages and storage |
| 15 | What happens at a limit | Block, charge extra, or warn. Suggest never blocking billing at the counter |
| 16 | Existing customers when prices change | Suggest keeping old terms until renewal |
| 17 | Refund and cancellation policy | Needed for the gateway and the terms |
| 18 | Discounts, partners and resellers | Affects the billing model if wanted early |
| 19 | Grace period length | Defined twice in code; choose one value |

## Product

| # | Decision | Notes |
|---|---|---|
| 20 | India first or international | Time zone, currency and tax are India-only in practice. Suggest India first |
| 21 | Languages | English only today; Tamil and Hindi are candidates |
| 22 | Offline billing | Costly, but shops may expect it. Test demand first |
| 23 | AI provider and customer consent | Decide what data may leave the platform |
| 24 | First connectors | Suggest Tally and WhatsApp |
| 25 | Expense approval before posting | Expenses post at once today |
| 26 | Owners approving their own requests | Allowed now for full-access users |
| 27 | Void rules | Suggest blocking voids in a past GST month and requiring a credit note |

## Operations

| # | Decision | Notes |
|---|---|---|
| 28 | Hosting, staging and who is on call | One API server cannot give high availability |
| 29 | Support channels and hours | "Priority support" needs a definition |
| 30 | Whether the repository stays public | It is public now, and these reports describe unfixed weaknesses |

## Already confirmed (not reopened)

Hybrid AI; templates and a visual builder; one core with industry experiences; integration marketplace; customer and supplier portals; hybrid pricing; shared database for standard customers and dedicated for enterprise; 14-day trial with the option to buy at once.
