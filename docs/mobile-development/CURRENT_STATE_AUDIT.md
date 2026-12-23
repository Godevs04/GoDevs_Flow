# Current state audit

Read from the code on 23 December 2026, before this phase changed anything. The nine defects below were each reproduced by a failing test.

## The app today

| Area | State |
|---|---|
| Platform | React Native 0.88, Expo 58, Expo Router, TypeScript |
| Server | The same API as the web app. No mobile-only business rules |
| Session | Refresh token in the phone's secure storage, access token in memory, app lock with biometrics |
| Data | TanStack Query. Every stored answer is keyed by organisation, user and branch |
| Sales | A bill is written to the phone with its key before it is sent, so a lost reply cannot create a second bill |
| Tests | Jest for logic and screens, Maestro scripts for the iOS simulator |
| Never tested | Android, a real iPhone, a real camera |

## Items and receiving before this phase

| Task | Phone | Server |
|---|---|---|
| Find an item by name, SKU, barcode | Works, 30 at a time | Works |
| Filter by category, brand, low stock; sort | Missing | Category only |
| Add or edit an item | Missing | Works |
| Variants | View | Works |
| Packs | View | Works |
| Item photo | Missing | Missing, on the web too |
| Scan a code | Works for finding | Works |
| Fill in details from a barcode | Missing | No provider exists |
| Purchase orders | View and approve | Works |
| Receive against an order | Missing | Works, partial deliveries included |
| Receive without an order | Missing | Works |
| Batch, expiry, serial numbers | View | Works |
| Attach the supplier's bill | Missing | Not possible on a receipt |

So the business logic was there. The work is screens, a few additions to the API, and the corrections below.

## Defects found

| # | Defect | Effect | Severity |
|---|---|---|---|
| 1 | Recording a supplier payment while receiving did not check the payment permission. Only the web screen hid it | A storekeeper could record money paid out | High |
| 2 | Purchase cost was sent to everyone who can see items, cashiers included | Margins visible to staff | High |
| 3 | Item stock was added up over all branches | A person limited to one branch saw every branch | High |
| 4 | A supplier's page listed receipts and orders of all branches | Same | High |
| 5 | A repeated receipt was saved once, but written into the history each time | Misleading audit history. Stock and books were right | Medium |
| 6 | An invalid date on a receipt caused a server error | No useful message | Medium |
| 7 | Adding an item had no protection against a repeat | A lost reply could create it twice | Medium |
| 8 | A 12-digit code and the same code with a leading 0 were treated as different | iPhone and Android report such labels differently | Medium |
| 9 | Variants could be made from a variant | Groups inside groups | Low |

Found while building, and corrected too:

| # | Defect | Effect | Severity |
|---|---|---|---|
| 10 | A brand, description, barcode or HSN could not be removed once saved | Wrong details stayed | Low |
| 11 | On the web, saving a pack without a barcode a second time was refused | Pack could not be changed | Medium |
| 12 | On the web, medicines were missing from the pickers for purchases, offers and adjustments, which listed a type the server refuses | A pharmacy could not pick medicines when entering a purchase | High |

Test files: `apps/api/test/p3-items-access.test.ts`, `tests/e2e/p3-items.spec.ts`.

Found or confirmed while the owner's decisions of 23 December 2026 were built, and corrected:

| # | Defect | Effect | Severity |
|---|---|---|---|
| 13 | Two people could save the same delivery. Four saves at the same moment were all accepted | Stock and the supplier's balance counted twice | Critical |
| 14 | A customer's page, statement and payments showed bills of all branches, also by direct request. The dues report and the low stock and stock value figures did the same | A person limited to one branch saw the others | High |
| 15 | With more than about 32,000 items, the stock list, low stock, stock value and items above MRP failed with an error | Screens unusable for a large catalogue | High |
| 16 | A search with two words found nothing unless they stood next to each other | Items seemed to be missing | Medium |

Two independent reviews of everything not pushed yet found these. Each was reproduced by a failing test, then corrected:

| # | Defect | Effect | Severity |
|---|---|---|---|
| 17 | Goods kept in batches could not be sold by the pack: the pack's price was compared with the MRP of one unit | A pharmacy could not sell a strip | High |
| 18 | An exchange on an unpaid bill, sent again after a lost reply, took the goods back twice | Stock and dues wrong | High |
| 19 | Cancelling a bill while its return was being saved did both | Stock, sales, GST and refund reversed twice | High |
| 20 | Cancelling a goods receipt while goods were being returned to the supplier did both | Stock and the supplier's balance reversed twice | Medium |
| 21 | A copied quotation gave its bill discount twice | Quoted too low | Medium |
| 22 | One bill dated before 1 April by one person and after it by another was saved twice | The rule of defect 13 could be missed | High |
| 23 | A cancelled customer payment still named bills of other branches | The rule of defect 14 could be missed | Medium |
| 24 | A farmer typed without a phone number became a new supplier each time, so the same produce could be entered twice | Stock and dues counted twice | Medium |
| 25 | Where documents may be viewed but not added, the person receiving goods could not add the photo of the bill | Bill photo missing | Low |

Test files: `p4-receiving-safety`, `p4-integrity`, `p4-customer-branches`, `p4-bill-photos`, `p4-large-catalogue` in `apps/api/test`, and `tests/e2e/p4-receiving.spec.ts`. What was built is in [Owner's decisions, built](DECISIONS_IMPLEMENTED.md).

## Existing pieces to reuse

- Server: item, variant, pack and receipt services, `once()` for repeat protection, document storage, custom fields, MRP rules.
- Shared: `calculateDocument`, pack arithmetic, whole-quantity rule, permission check.
- Phone: `PagedList`, `QueryScreen`, `BottomSheet`, `Scanner`, `ConfirmationDialog`, the supplier picker, the cash question, the sale's resend method.
- Web: the receiving screen's rules for packs, prefilled order lines and payment.
