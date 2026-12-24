# Add-ons and billing by use: what is ready

Checked on 24 December 2026 at commit `601b3ed`, **by reading the source code only**. Nothing was run. Online payment through Razorpay is being built now and was not checked. This paper names no prices and no amounts, because none are approved.

**Since then, on the same day:** item photos are counted as storage (gap 2), and the Modules page obeys the "packs are not ready" switch (gap 3). The other gaps and all decisions are open. Nothing was put on sale.

## Result

- **The system for add-ons exists.** You can define an add-on, give it a price, sell it, renew it and end it without a programmer.
- **Nothing is on sale.** No add-on is defined in the project and no price is set. **Keep it that way for the launch.**
- **Three could be sold first:** more users, more branches and more stock locations. They need your prices and working online payment.
- **Billing by use does not exist.** The system counts messages, workflow runs and API requests. It cannot charge for use above an amount.
- **AI, reading bills from photos, SMS, dedicated servers and priority support are not built.** The system refuses to switch them on.

## What the system can do today

| Part | Today | Evidence |
|---|---|---|
| One central list of features | Yes. Each is "available", "built but not approved" or "not built". The last kind cannot be switched on for anyone | `packages/shared/src/entitlements/index.ts` |
| Adding up plan, add-ons and special agreements | Yes, in one place on the server | `resolveEntitlements`; `apps/api/src/lib/entitlements.ts` |
| Defining and pricing add-ons | Yes, in the staff console. Monthly, yearly, once, or by contract | `apps/api/prisma/schema/entitlements.prisma:21`; `platform/catalogue.routes.ts` |
| Protection against publishing by mistake | Yes. It needs a price, approved features and the name typed by hand | `catalogue.routes.ts:65-72, 94-100`; test `p5-entitlements`: "are published only with their name typed" |
| Buying | Yes. It starts once the payment is confirmed. Not possible during the trial | `billing.service.ts:928`, `addonQuote`; test "start only with a confirmed payment, once" |
| Renewing and removing | Yes. Renews with the plan and ends with the period. Removal is refused while its room is in use | `billing.service.ts:1034, 1216`; tests "are renewed with the subscription", "cannot be removed while what they bring is in use" |
| Special agreements for one customer | Yes, with a reason and an end date | test "replace plan and add-ons for one business only, end by themselves" |
| Counting use | Yes, by calendar month. The same use is not counted twice | `lib/entitlements.ts:71`, `recordUsage`; test "counts a use once however often it is reported" |
| Charging for use above the amount | **No** | Nothing found |

Modules such as payroll are sold in a separate way, on the Modules page. That also works without the list above.

## Each add-on

"Yes" means that the code can do it. It has not been tried on a running system. "Buy" always depends on your price and on online payment.

| Add-on | Set up | Count | Limit | Buy, renew, remove | What is missing | Publish now? |
|---|---|---|---|---|---|---|
| **More users** | Yes | Yes | Yes, refused at the limit | Yes | Price. Limits for Starter and Growth. Gap 1 below | **No**, first candidate |
| **More branches** | Yes | Yes | Yes, refused | Yes | The same. Decide if a stock location comes with each branch, because the two are counted separately | **No**, first candidate |
| **More stock locations** | Yes | Yes | Yes, refused | Yes | Price and limits | **No**, first candidate |
| **More storage** | Yes | In part: item photos are missing | In part | Yes, but refused today because storage is unlimited and there is nothing to buy | A storage amount for each plan. Counting item photos | **No** |
| **Industry packs** | Yes, as modules | Not needed | One for each business, by its trade | Yes, as modules | Pilots. The Modules page must obey the "packs are not ready" switch. A second trade in one account is not built | **No**, not before the pilots |
| **AI credits** | No | No | No | No | Everything: the AI itself, credits and counting | **No** |
| **Reading bills from photos (OCR)** | No | No | No | No | Everything. Only a name in the list | **No** |
| **WhatsApp messages** | Yes | Yes, when sent | No. The customer is only told | Yes, but there is nothing to buy while plans are unlimited | An account with a provider, an amount for each plan, and a decision on what happens at the end of it | **No** |
| **SMS** | No | No | No | No | Everything | **No** |
| **API requests** | Yes | Yes | Yes, refused at the limit, also at the same moment | No. Publishing is blocked | Your approval of the API. It belongs to Professional, which stays hidden | **No** |
| **Automatic workflow runs** | Yes | Yes | No. The customer is only told | Yes, but there is nothing to buy while plans are unlimited | An amount for each plan and a decision on what happens at the end of it | **No** |
| **Custom integrations** | No | No | No | No | It is project work, not a product. Offer and invoice by hand | **No**, by enquiry |
| **Dedicated servers** | No | No | No | No | Not built. It cannot be switched on even by contract | **No**, by enquiry |
| **Priority support** | No | No | No | No | Agreed answer times, and a way to measure them | **No** |

Evidence: feature list `entitlements/index.ts:32-60`; WhatsApp and email `customization/notify.service.ts:125`; workflow runs `workflow.service.ts:107`; API requests `integrations/public-api.routes.ts:43, 88`; storage `documents/room.ts`; "nothing to buy" `billing.service.ts:938`.

## Gaps to close before selling

| # | Seriousness | Gap | Smallest fix |
|---|---|---|---|
| 1 | **Medium** | **More room can be kept without paying.** A customer orders the removal of an add-on, fills the room again before the period ends, and keeps everyone afterwards. Nobody new can be added, but the extra people keep working. The same happens when a one-time add-on or a special agreement ends. (`billing.service.ts:1216`, `dropScheduledAddons`) | Check again at the end of the period. If the room is in use, keep the add-on and bill it, or ask the customer to choose who stays |
| 2 | **Medium** | **Item photos are not counted as storage** (`catalog/photo.ts:55-67`) | Count them before any storage is sold |
| 3 | **Medium** | **The Modules page ignores the "packs are not ready" switch** (`tenant-billing.routes.ts:254`) | Obey the switch, and leave the packs out of the launch file |
| 4 | **Medium** | **A renewal uses the price of that day.** If you raise a price, existing customers pay it at the next renewal | Decide this, and tell customers in advance |
| 5 | **Low** | **No email at 80% or 100% of an amount.** The app shows it, but nobody is written to | Add the email before any limited amount is sold |
| 6 | **Low** | **No automatic check that the counted total is right.** Staff can correct it by hand, with a reason | A nightly comparison, needed before charging by use |
| 7 | **Later** | **No charge for use above the amount** | Do not build it now. Selling fixed packages is simpler and gives customers no surprise bills |

## Proposed order

1. **Launch:** publish no add-on. Fill in the limits of Starter and Growth.
2. **After online payment works:** close gap 1, approve prices, and sell users, branches and stock locations.
3. **After that:** close gap 2, decide storage amounts, and sell storage.
4. **After the pilots:** industry packs.
5. **Only when built and approved:** everything else.

## Your decisions

1. How many users, branches and stock locations, and how much storage, do Starter and Growth have?
2. What do additional users, branches and stock locations cost?
3. May Starter customers buy accounts, staff records and documents one by one, or must they move to Growth? With the launch file in the project, the app would offer them.
4. When a price rises, do existing customers keep the old one?
