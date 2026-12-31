# Stage 1: what was built

31 December 2026. Branch `fix/gst-unregistered-shops`, started from commit `711ae12` (main after merge request 20). Three local commits: `35bba12` server, `3354f78` website and guide, `4c398ba` phone app.

**Not pushed, not merged, not deployed. No production database was opened or changed.** All work ran on a separate test database on this computer.

## Corrected

### 1. A shop without a GSTIN no longer gets input credit
- **Before:** a supplier's GST was booked as money to get back, for every shop. For goods of ₹600 with ₹108 GST the stock was valued at ₹600 and the GST summary showed ₹108 credit.
- **Now:** the stock is valued at ₹708, the average cost and the profit follow, and the GST summary shows no credit. The supplier's bill, its GST lines and the amount owed stay exactly as on paper.
- The branch that receives the goods decides, by its own GSTIN or that of the company.
- The receipt remembers how its GST was booked. A return or cancellation follows the receipt, also after the shop registers or gives up its GSTIN.
- The same rule holds for expenses, trips, crops, projects, staff claims and contractor bills.
- Website and phone say "GST, part of the cost" before saving, and the saved receipt says where its GST went.

### 2. Shoe quotations above ₹2,500
- **Before:** when such a quotation was turned into a bill, the program compared the quoted 18% with the 5% stored on the item and reported a rate change that did not exist. On the website this was a wrong notice. A caller that sent no choice was refused. The bill itself was right either way.
- **Now:** no notice, unless the rate really changed.
- The earlier plan said the user was blocked until choosing a rate. Running it showed that this is not so on the website.

### 3. Notices on the item form, web and phone
- A price with GST included between ₹2,625.01 and ₹2,950 for an item that follows the price rule: the form says that the law gives no clear rate there, and names the clean prices.
- The price rule chosen for an HSN outside 61 to 64, or for 6406: the form asks to check it.
- Nothing is refused, and no rate is changed.

## Not touched
Composition suppliers, waiting or confirmed credit, reverse charge, discounts after the sale, old records, existing tax rates, plans, prices, trades, Render and Vercel. The open defects 6, 7, 8, 10 and 11 of the audit are not part of this branch.

## Database change
One: migration `20270102090000_purchase_tax_use` adds the column `taxUse` to `purchase_receipts`, with the values `credit` and `cost`. All existing rows read `credit`, which is how they were booked.

Tried on a copy of the test database with 192 purchases of 21 businesses: 833 lines of totals were the same before and after, and the separation between businesses stayed on. The version of the server that is live today works with the new column. **The new server does not work without it, so the database must change first, then the merge**, because Render publishes main by itself.

## Files changed
45 files, 699 lines added, 79 removed.

| Area | Files |
|---|---|
| Database | `apps/api/prisma/schema/purchasing.prisma`, `construction.prisma` (comment only), the migration, `database/sql/01_schema_ddl.sql` (generated) |
| Server | `apps/api/src/lib/gst.ts`; in `apps/api/src/modules`: `purchasing/purchase.service.ts`, `accounting/statements.ts`, `accounting/accounting.routes.ts`, `sales/quotations.routes.ts`, `construction/construction.routes.ts`, `logistics/logistics.routes.ts`, `hrm/reimbursements.routes.ts`, `projects/costing.ts`, `projects/projects.routes.ts`, `agriculture/agriculture.routes.ts` |
| Shared | `packages/shared/src/billing/gst.ts` |
| Website | `apps/web/src/lib/session.ts`; in `apps/web/src/app/modules`: `buy/lines.tsx`, `buy/PurchasesPage.tsx`, `buy/PurchaseOrdersPage.tsx`, `stock/ProductsPage.tsx`, `money/ExpensesPage.tsx`, `projects/ProjectDetailPage.tsx`, `agriculture/InputsPage.tsx`, `logistics/TripPage.tsx`, `construction/ContractorsPage.tsx`, `people/ReimbursementsPage.tsx` |
| Phone | in `apps/mobile/src`: `session/store.ts`, `api/types.ts`, `features/receiving/Estimate.tsx`, `features/items/ItemFields.tsx`, `app/receiving/review.tsx`, `app/purchase-orders/edit.tsx`, `app/purchases/[id].tsx`, `app/expenses/new.tsx` |
| Tests | new `apps/api/test/shop-without-gstin.test.ts` and `tests/e2e/p12-shop-without-gstin.spec.ts`; added to `stock-and-gst.test.ts`, `hr-completeness.test.ts`, `gst.test.ts`, `receiving.test.tsx`, `items.test.tsx` |
| Guide | `docs/user-guide/06-purchasing.md`, `08-accounts.md`, `17-workshop-and-transport.md` |

## What shops will notice
- **Shops without a GSTIN:** the cost of newly received stock rises by the GST, and the profit shown per sale falls to the true figure. Selling prices do not change. Stock received earlier keeps its old cost, so the average cost moves over gradually.
- **Shops with a GSTIN:** nothing changes for their purchases.
- **Phones:** the server decides, so the booking is right with app 1.1.0 too. The new texts need a new build. Until then the phone shows the GST of a purchase without saying that it is part of the cost.

## Known limits
See [the remaining gaps](STAGE_1_REMAINING_GST_GAPS.md). The most important: a shop under the composition scheme has a GSTIN, so it still gets credit it may not take.

## Going back
- **Before the merge:** nothing to undo.
- **After the merge:** publish the previous server version. The column stays; the old server ignores it.
- Receipts booked as cost stay correct in the books. **But the old version treats every receipt as credit:** its GST summary would show their GST as credit, and a **return** of such a receipt would be booked wrongly. Cancelling stays right, because it reverses the original posting. After going back, do not return goods from receipts made in between until the new version is back. A fault is better corrected forward.

## Decisions still open
- Owner: when to publish, and whether shops without a GSTIN are told beforehand that their profit figures will change.
- Accountant: the nine questions in [the remaining gaps](STAGE_1_REMAINING_GST_GAPS.md).

## Steps to publish, each with its own approval
1. Push the branch and open a merge request.
2. Fresh backup of the live database, proven by restoring it elsewhere.
3. Run the migration on live and check it.
4. Merge. Render and Vercel publish by themselves.
5. Check the live website.
6. A new phone build, whenever the owner wants one.
