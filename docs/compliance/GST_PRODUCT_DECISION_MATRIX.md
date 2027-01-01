# GST: what GoDevsFlow should do

31 December 2026. **The owner approved D1 to D12 as advised, the same evening. Step 0 is built and waits for acceptance ([report](../qa/MODULE_ACCEPTANCE_REPORTS/02-gst-0-honest-words.md)), the rest is not;** what needs a professional stays unbuilt. Reasons and sources: [register](GST_LEGAL_RESEARCH_REGISTER.md). "Open" law is never decided by the program alone.

**No GST rate changes in production through this paper.**

## 1. Decisions for the owner

| No. | Question | Our advice | Why | If we do nothing |
|---|---|---|---|---|
| D1 | Shoes and clothes from ₹2,625.01 to ₹2,950 with GST (Q1) | **Keep 18%**, keep the notice, show the two clean prices | The law has no answer. Too much tax can be discussed later, too little brings interest | As today |
| D2 | A discount on the whole bill alone brings a pair under ₹2,500 (Q2) | Ask the cashier: "Give it on this item?" | The law does not say how to share | Risk stays invisible |
| D3 | Delivery by the online shop (Q3) | **Rate of the goods**, after confirmation by a professional | The Act treats it as one supply | 18% also for 5% goods; customers may pay too much |
| D4 | Discount after the sale (Q4) | Build it. Two kinds: with and without GST | The law makes it easier since 1 November 2026 | Shops write it by hand |
| D5 | Sale before, discount after 1 November 2026 (Q5) | Offer only the kind without GST, unless an earlier agreement is confirmed | Right under both readings | – |
| D6 | Reverse charge (Q6) | Build with a list. **Start with rent.** Never automatic | Most registered shops with an unregistered landlord need it | The shop must do it outside our program |
| D7 | Amendment Act 2026 (Q7) | Law since 31 December 2026, mostly from 1 April 2027. Compare the Act, then plan step 8 | The condition "after assent" is met | Wrong credit from April 2027 on |
| D8 | Credit not checked with GSTR-2B (Q8) | **"Waiting" as own state and account.** Until then, rename the figure | Today the program can show too little tax | Risk for every registered shop |
| D9 | Old wrong credit (Q9) | Guided correction, shop by shop | No entry fits all | Wrong stock and profit remain |
| D10 | Composition shops (N4) | **Say clearly that we do not support them,** then build a setting | They may not charge GST | Unlawful bills are possible |
| D11 | Trades at 5% without credit (N3) | Setting per business, with date; credit goes to cost | Restaurants, hotels, beauty services | Credit shown that does not exist |
| D12 | Advances for services (N1) | GST on receipt, taken off at the bill | Section 13(2) | GST reported a month or more too late |

## 2. Building rules

| Topic | Rule |
|---|---|
| **Rules with dates** | One table: rule, value, from, until, notification, state (*effective, notified, proposed, ended*), who approved it. **No rate, limit or date anywhere else in the program** |
| **Which date** | The date of the transaction. For a credit note: rate and discount rule of the first bill |
| **Registration of a business** | Per GSTIN, with dates: not registered, regular, composition. History is kept, never overwritten |
| **Each GSTIN alone** | Its own series, credit, returns and rate choices. Credit is never moved between GSTINs or businesses |
| **Several businesses of one owner** | A rule of the law is shared. A *choice* ("our restaurant is at 5%", "our transport charges GST") belongs to one business and is never copied or offered to another |
| **Supplier** | Status with dates and proof: regular, composition, not registered, unknown. **"Unknown" is not "not registered"** |
| **Booking and credit apart** | The purchase books what was paid. Whether GST is credit is a second, later step |
| **Changes** | Only by a new entry: who, when, why, link to the old one. Nothing is overwritten |
| **States** | As in [Q8](GST_LEGAL_RESEARCH_REGISTER.md#the-state-gst_credit_waiting). Moving to *eligible* or *availed* needs a person |
| **New law** | Prepared switched off. An approval with the number of the Act switches it on, and the approval is recorded |
| **Words on the screen** | "Estimate", "please check". Never "GST compliant", "certified" |

## 3. Gaps today

| # | Gap | Effect | Weight |
|---|---|---|---|
| L1 | Credit counts at once, without GSTR-2B | Tax payable too low | **High** |
| L2 | No composition | GST on bills that may not have it | **High** |
| L3 | Credit booked in trades without credit | Tax payable too low, cost too low | **High** |
| L4 | No reverse charge on purchases | Tax missing in the summary | **High** |
| L5 | Rates and limits fixed in the program, without dates | A change of law needs a new version; old bills could be judged by new rules | **High** |
| L6 | Advances for services without GST | Tax reported late | Medium |
| L7 | Delivery of the online shop always 18% | Perhaps too much | Medium |
| L8 | No credit note without returned goods | Discount by hand | Medium |
| L9 | GSTIN of the seller is not kept on the bill; a reprint shows today's | Wrong reprints after a change | Medium |
| L10 | No warning after 180 days, or before 30 November | Credit lost or interest | Medium |
| L11 | Shared bill discount can move the rate silently | Rate open to dispute | Medium |
| L12 | GST on expenses is shown but not claimable | Shop pays more than it must; safe side | Low |
| L13 | No e-invoice. From 1 January 2027 also for own invoices | Businesses above ₹5 crore need another tool | Low now, **say it before a sale** |
| L14 | No way to correct wrong old credit | See D9 | Medium |
| L15 | Salon services start at 18% instead of 5%. Built 1 January 2027, not released: [report](../qa/MODULE_ACCEPTANCE_REPORTS/05-gst-2b-beauty-services.md) | GST charged too much, credit shown that does not exist | **High** |

## 4. Order of work

Each step is its own module with its own approval. None starts before Phase Zero is accepted.

| Step | Content | Closes | Needs first |
|---|---|---|---|
| 0 | **Words only:** "GST on purchases, not checked with GSTR-2B"; note that composition is not supported | Eases L1, L2, L13 | D8, D10 |
| 1 | Rules with dates, registration with dates, GSTIN on the bill | L5, L9, base for L2 | – |
| 2 | Composition, trades without credit. Built 1 January 2027, not released: [report](../qa/MODULE_ACCEPTANCE_REPORTS/04-gst-2-schemes.md) | L2, L3 | Step 1, D10, D11 |
| 3 | Credit in states, GSTR-2B import, warnings, expenses | L1, L10, L12 | Step 1, D8 |
| 4 | Reverse charge: rent, then transport, scrap, the rest | L4 | Steps 1 and 3, D6 |
| 5 | Advances for services, delivery | L6, L7 | Step 1, D3, D12 |
| 6 | Discount after the sale; question at bill discount | L8, L11 | Step 1, D2, D4, D5 |
| 7 | Guided correction | L14 | Step 3, D9 |
| 8 | New law of 2027 | – | Assent is there; comparison with the Act, D7 |

**Beside Business Data Migration:** that module can go first. It must only not call old GST "credit": [review](OPENING_BALANCES_ACCOUNTING_REVIEW.md).
