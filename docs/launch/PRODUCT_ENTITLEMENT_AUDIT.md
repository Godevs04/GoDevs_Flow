# What each plan really allows

Checked on 24 December 2026 at commit `601b3ed`, **by reading the source code only**. No test was run, no server was started and no database was opened. Tests are named where they exist; they were read, not run. Payment code was not checked, because it is being changed now.

It builds on [the check of the pricing page](../website/PRICING_ENTITLEMENT_DISCREPANCIES.md). Points found there are not repeated.

## What has been done since

State on 24 December 2026, on the branch `phase-6/launch`. The tests named here were run.

| Numbers | State |
|---|---|
| 1, 6: Professional on the homepage and its features in the app | Fixed. The server answers "not found" for features that are not on sale (test `launch-growth`) |
| 2, 3: purchase orders | Fixed. The rest of an order can be closed, and open orders do not block Starter after a lapse (test `launch-growth`) |
| 4: item photos | Fixed. They count as storage and are refused when it is full |
| 5: storage amounts and the other limits | **Your decision, still open** |
| 7: industry packs | Fixed. Every page obeys the "packs are not ready" switch. The launch file still contains the three packs, because the trades themselves use them |
| 8: other trades | Fixed. They start with all modules of their plan |
| 9: "In preparation" | The box with three named trades is gone. The homepage only says that setups for particular trades are in preparation |
| 10, 11, 13, 14 | Fixed: the text, the two actions at once, old export files, and the night closing after a lapse (tests `launch-growth`, `jobs`) |
| 12: sign-up without a plan starts on Growth | Unchanged, and now visible: the form names the plan. **Your decision** |
| Web: a price for each variant value | Added |
| Phone: orders, own report dates, suppliers, cash and stock tests | See `docs/mobile/IMPLEMENTATION-STATUS.md` |

## Result

| Question | Answer |
|---|---|
| Is Starter enforced on the server? | **Yes.** No way around the plan was found. The server refuses, not only the menu. |
| Is Growth enforced on the server? | **Yes**, in the same way. |
| Are the limits enforced? | **Users, branches and stock locations: yes**, also when several requests arrive together. **Storage: only in part.** Item photos are not counted, and no plan has a storage amount yet. |
| Is Professional hidden? | **No.** The homepage still shows it. Inside the app its name never appears, but a few descriptions of its features can be reached. |
| Is Growth ready? | **On the web: yes for daily work**, with two gaps. **On the phone: built, but never tried on a real phone.** |

**Fix before the public trial:** numbers 1, 2, 3 and 8 below.

## Problems, most serious first

"Proven" is not claimed for any of these: they follow from the code, and nobody has tried them on a running system.

| # | Seriousness | What happens | Smallest fix | Evidence |
|---|---|---|---|---|
| 1 | **High** | **The homepage shows Professional.** It has a card, a table column, a step in the upgrade path, an "Ask about Professional" button and mentions in two feature explanations. You decided that it stays hidden. | Take it out of the public texts and the list of plans. Keep the internal setup. A browser test expects Professional today and must change too. | `apps/web/src/home/pricing/content.ts:24-25, 78-89, 130-219, 230, 259-260`; `tests/e2e/landing.spec.ts:12, 29-31, 74` |
| 2 | **High** | **A purchase order that was only partly delivered can never be closed.** If the supplier does not send the rest, it cannot be cancelled. While it is open, the customer cannot move from Growth to Starter, not even during the trial. The message says "Receive or cancel", but cancelling is refused. | Add "Close, nothing more is coming" for partly received orders. | `purchasing.routes.ts:206` (cancel); `billing.service.ts:321-324`; web `PurchaseOrdersPage.tsx:220` |
| 3 | **High** | **A customer can get stuck after a Growth trial.** The trial ends with an open purchase order and the customer wants Starter. Starter is refused because of the order. The order cannot be cancelled because everything is locked after the trial. The customer can only buy Growth or write to you. | When the trial or plan has ended, do not let open orders block the choice. They stay stored. | `billing.service.ts:321-324, 660`; `middleware/auth.ts:79`. No test for this case was found |
| 4 | **Medium** | **Item photos use storage without limit.** They are neither counted nor refused. | Save the size of each photo, count it, and check the room before saving. | `catalog/photo.ts:55-67`; `documents/room.ts:8-10` |
| 5 | **Medium**, your decision | **Storage is unlimited in Starter and Growth**, because no amount was decided. The only exception is bill photos without the Documents module (table below). Limits for users, branches and stock locations are also still empty in the launch file; setup refuses until they are filled in. | Decide the amounts. The code can already enforce them, except for number 4. | `packages/shared/src/entitlements/index.ts:142-144`; `apps/api/setup/catalogue.example.json` |
| 6 | **Medium** | **Descriptions of Professional features can be reached by customers.** A signed-in owner who types the address of the integrations page reads that the Public API is not part of the plan. Any signed-in person can ask the server about any feature, including ones that are not built, such as AI. The word "Professional" is not shown. | Answer "not found" for features that are not on sale and that the business does not have. Leave them out of the plan overview. | `tenant-billing.routes.ts:185, 196`; `entitlements.service.ts:38-41`; `IntegrationsPage.tsx:60, 130` |
| 7 | **Medium**, as soon as industry packs are published | **The app would sell industry packs before the pilots.** The public list obeys the "packs are not ready" switch. The Modules page inside the app does not. The launch file contains three packs. | Take the packs out of the launch file, and let the Modules page obey the same switch. | `packages/shared/src/billing/plans.ts:6`; `public.routes.ts:30`; `tenant-billing.routes.ts:254` |
| 8 | **Medium** | **Most trades start with an empty app.** Sign-up offers 20 kinds of business. Only four choices (retail, boutique, supermarket, electronics) switch on their modules. A pharmacy or a wholesaler sees no billing and no stock until the owner opens Modules and switches them on one by one. The Home page only links there. | For every other trade, switch on the modules of the plan at sign-up. | `auth-pages.tsx:228`; `packages/shared/src/industry/index.ts:85-87`; `experience.service.ts:17-20`; `HomePage.tsx:237-243` |
| 9 | **Medium**, your decision | **The homepage names three trades as "In preparation".** You decided not to advertise industries before the pilots. | Remove the box. | `LandingPage.tsx:361-376` |
| 10 | **Low** | **The offer text for approvals promises too much.** It says "large orders, discounts or leave". Discounts cannot be sent for approval. | Remove "discounts". | `entitlements/index.ts:35` |
| 11 | **Low** | **Two actions in the same instant could pass a rule**: switching on a module, or adding a user, exactly while the plan becomes smaller. The result would be one module or person too many. | Use the same lock for both actions. | `module.service.ts:37-54`; `core/limits.ts:17`; `billing.service.ts:311` |
| 12 | **Low** | **Someone who signs up without choosing a plan starts on Growth.** | Your decision: keep it, or ask for a plan. | `onboarding.service.ts:11` |
| 13 | **Low** | **Finished export files are not deleted from storage.** They can no longer be downloaded after 24 hours, but they remain. | A daily clean-up. | `jobs/exports.ts`; no delete found |
| 14 | **Low**, hotels are not for launch | **The automatic night closing for hotels keeps running** after the subscription has ended. | Check the subscription first. | `hotel/night-audit.ts:114-130` |

## 1. Is each plan enforced?

All 733 server addresses were listed with a small script. Every group that serves a business checks the person's right and the plan. The rest are sign-in, the person's own account, public pages and signed file links, or have their own check.

| Possible way around | Starter | Growth | Evidence (tests were read, not run) |
|---|---|---|---|
| Opening an address directly, or using a known record number | Refused | Refused for what is not in the plan | `middleware/auth.ts`, `requirePermission`; test `p0-starter-accounts`: "refuses the accounting ones, in the menu and on the server" |
| Phone app | Refused, also after renewing the session or claiming to be a browser | Included | test `p5-entitlements`: "is refused on Starter by the server, for every business request", "keeps being refused after the session is renewed" |
| Live updates on the phone | Refused, checked again every minute | Included | `realtime.ts`, `phoneAllowed` |
| Purchase orders | Refused, also from the construction module | Included | `entitlements/index.ts`, `heldBackPermissions` |
| Accounts, staff records, documents | Refused | Included | test `p0-starter-accounts` |
| Approval workflows | Cannot be saved, published or restored | Included | test `p5-entitlements`: "cannot be switched on without the feature" |
| Reports, exports, imports | Same rights as the screen. A background export checks again when it runs | Same | `jobs/runs.service.ts`, `missingPermission` |
| Public API and webhooks | Refused | Refused | test `p5-public-api`: "nobody on Starter or Growth can make a key" |
| Module that the plan does not have | Cannot be switched on | Cannot be switched on | `module.service.ts:46`; test `modules`: "refuses modules not in the plan" |
| Moving to a smaller plan | Refused while something does not fit. All reasons are listed and nothing is deleted | Same | test `p5-entitlements`: "lists every obstacle beforehand, refuses, and removes nothing" |
| End of the trial | Everything closes except settings, users and billing. Records are kept | Same | test `modules`: "a lapsed trial disables paid modules but keeps data and core access" |

**One thing nobody can prevent:** the server knows our own phone app. A home-made app that pretends to be a browser is treated as a browser. This gives no extra data or rights.

**Approvals:** if approvals end through a special agreement that runs out, existing rules keep working. They are not silently removed. This looks intended.

## 2. Limits

| Limit | Enforced? | At the limit | Several requests at once |
|---|---|---|---|
| Users | Yes. Only active people count. Switching a disabled person on again is also checked | Refused: "Nothing was changed" | Safe. Test `p2-access`: five at once, one gets in |
| Branches | Yes, also when an archived one is brought back | Refused | Safe. Test `p2-access` |
| Stock locations | Yes, also for construction sites | Refused | Safe by the same code. No test of its own seen |
| Storage, documents | Ready, but no amount is set | The file is refused; everything stored stays | Safe. Test `p5-entitlements`: "two at once cannot both take the last space" |
| Bill photos | Yes: 6 for each receipt, 5 MB each. Without the Documents module also 2 GB in total | The photo is refused; the receipt stays | Safe. Test `p4-bill-photos` |
| Item photos | **No** (number 4) | Nothing happens | Not applicable |
| Industry pack | One for each business, by its trade. Changes are free in the trial; after that one free change in the period you set in the console | A further change is refused | Safe. Test `p2-industry-change`: "sent twice at once uses the free change once" |

Evidence: `core/limits.ts`, `assertRoomFor`; `users.routes.ts:78, 125`; `org.routes.ts:61, 78, 101`; `construction.routes.ts:135`; `receipt-files.routes.ts:59-74`; `config.ts:65-67`.

## 3. Where a customer could see Professional

| Place | Result |
|---|---|
| Homepage | **Shown** (number 1) |
| Sign-up, public plan list, billing page, plan change | Not shown, and refused by the server. Test `p0-starter-accounts`: "advertises Starter and Growth only", "refuses to start, quote or switch to a plan that is not for sale" |
| Upgrade suggestions on web and phone | Only published plans are named. Test `p5-entitlements`: "name only published things" |
| Phone app | The word does not occur |
| Emails | No email names a plan that is not on sale |
| Plan overview and direct addresses | Feature descriptions without the name (number 6) |
| Program files sent to the browser | Contain the descriptions of all features. Only someone who searches the files sees them |
| Setup and staff console | The launch setup accepts only Starter and Growth. A plan with unapproved features cannot be published. Staff can see everything |

## 4. Is Growth ready?

**The largest gap is the same for every phone line below:** the app has only been seen on an iPhone simulator. An Android version has never been built, and the 23 steps for real phones have not been done (`docs/execution/REAL_DEVICE_TEST.md`). It is not in the app stores.

| Area | Web | Phone | Tests that exist | Exactly what is missing |
|---|---|---|---|---|
| Items | Complete, with import, labels, photos and packs | Add, edit, photo, packs, categories, archive | Phone ITEM-001 to 018; server `p3-items-access`, `p2-packs`, `p4-large-catalogue` | Phone: import and label printing |
| Goods receiving | Complete, with or without an order | Same, with part deliveries, batches, serial numbers and bill photos. A lost connection does not create a second receipt | Phone GRN-001 to 016 and 020 to 024; server `p4-receiving-safety`, `p4-bill-photos` | Phone: returning goods to the supplier; adding, editing and paying suppliers |
| Purchase orders | Create, edit, approve, receive | See, approve, send back, cancel, receive | Phone GRN-013, GRN-015, PUR-002; server `operations`: "runs a purchase order through approval and partial receipt" | Both: closing a partly delivered order (number 2). Phone: **creating and editing an order** |
| Barcode, camera | None. A hand scanner or typing works | Works in the code for common shop codes and QR | Phone ITEM-006, 007, 010, 018 and GRN-003, with a pretended camera | A test with real cameras. Item details from a product service: none is connected |
| Barcode, typing | Works | Always offered beside the camera | Same | Nothing found |
| Simple variants (one difference, such as size) | Works | Works, with a preview | Phone ITEM-003, 015, 016; server "makes variants of the main item only" | See next line |
| Advanced variants (up to 4 differences, 200 combinations) | Works, **but no different price for each value** | Works, with a price for each value | Same | Web: price for each value. The server already accepts it (`ProductsPage.tsx`, `VariantDialog`) |
| Stock by branch | Complete, with stock counts | Stock, movements, transfers, corrections | Server `p0-branch-access`; `p3-items-access`: "sees the stock of that branch only"; `operations`: "moves stock between locations in two steps" | Phone: stock counts; transfers and corrections of items with batch or serial number; **any phone test of transfers and corrections** |
| Cash shift | Complete | Open, cash in and out, close, recount | Server `p1-cash-drawer` and `p2-cash`, 21 tests; phone SHIFT-001 and 002 | Phone tests for cash in and out, a lost connection, a refused close and a recount |
| Standard reports | All, with CSV files | 17 reports for today, 7 days, this month, last month | Phone IND-004, "report cells use the column type"; server "exports reports as CSV" | Phone: own dates and files to download |

**Is the cash shift reliable?** From the code, yes. The server calculates the expected cash. Cash in and out is saved once, even if it is sent twice. A second opening or closing is refused, so after a lost connection the person sees "already open" or "already closed" and no money is counted twice. A recount with the same figure is not saved a second time.

## Checked and right

- Starter and Growth: every line in section 1.
- Users, branches and stock locations: limits hold, also at the same moment and when something is brought back.
- Archived branches and stock locations cannot sell or receive goods.
- "Goods only against an order" cannot be switched on without purchase orders, so it cannot lock a Starter shop.
- Bill photos work on Starter while the Documents module stays closed.
- A customer keeps the plan as it was bought when you change the plan later.
- An add-on cannot be removed while its room is in use, and a payment that comes late does not force a plan that no longer fits.
- Professional cannot be bought, chosen or published.

## Not proven

- Anything on a running system or a real phone.
- The plans, prices and limits stored on the live system.
- Number 11 (two actions in the same instant).
