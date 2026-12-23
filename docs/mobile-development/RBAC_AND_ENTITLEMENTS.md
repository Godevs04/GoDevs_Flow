# Permissions and plans

There is one permission system, in `packages/shared/src/permissions`, enforced by the server. The phone uses the same check only to decide what to show.

## Items and receiving

| Capability | Permission | Scope | Change in this phase |
|---|---|---|---|
| View items | `catalog.product.view` | Items: whole business. Stock figures: the person's branches | Stock is now limited |
| Create items, variants | `catalog.product.create` | Whole business | |
| Edit items, packs, photo | `catalog.product.edit` | Whole business | Photo is new |
| Change prices | `catalog.price.edit` or `catalog.product.create` | Whole business | |
| Archive or restore | `catalog.product.delete` | Whole business | |
| View costs | See below | | Costs are now withheld |
| View purchase orders | `purchasing.order.view` | The person's branches | |
| View a supplier's receipts and orders | `purchasing.supplier.view` | The person's branches | Now limited |
| Receive goods, with or without an order | `purchasing.receipt.create` | The receiving branch, checked by the server | Without an order only while the business allows it |
| Say that a look-alike is another delivery | `purchasing.receipt.create` | A receipt of a branch the person cannot open is only hinted at, without number or amount | New, with a reason in the audit log |
| Make orders compulsory | `core.organization.configure` | Whole business | New |
| See photos of a bill | `purchasing.receipt.view` | The receipt's branch | New |
| Add a photo of a bill | `purchasing.receipt.create` | The receipt's branch | New |
| Remove a photo of a bill | One's own; the owner; or `documents.document.delete` | The receipt's branch | New |
| View a customer's bills, payments and statement | `crm.customer.view` | The person's branches. The total owed stays for the whole business | Now limited |
| Pay the supplier while receiving | `purchasing.payment.create` | Same | Now checked by the server |
| New MRP or selling price while receiving | `catalog.price.edit` | | |
| Cancel a receipt | Owner only, with a reason | Reversal, never deletion | |
| View stock | `inventory.stock.view` | The person's branches | |

## Who sees costs

Purchase price, average cost and stock value are left out of the answer unless the person holds one of these:

- `catalog.price.view` or `catalog.price.edit` (prices and costs)
- `catalog.product.create` (they enter the purchase price)
- `inventory.valuation.view`, or `inventory.adjustment.create` (they enter the cost of added stock)
- Creating or viewing purchase orders and receipts (the cost is on them)
- `restaurant.recipe.view`, `manufacturing.bom.view` (the cost is what those screens show)

Selling prices and MRP are not affected.

A supplier's balance and account statement stay for the whole business, because the debt is owed by the business and not by a branch.

## Other checks

| Check | State |
|---|---|
| Organisation isolation | Enforced in the database by row-level security. The phone cannot name an organisation |
| Branch sent by the phone | Compared with the person's branches on every write |
| User limit of the plan | Enforced on the server, fixed in an earlier phase |
| Module switched off | The server refuses, and the menu entry disappears when the session is refreshed |
| Session expiry and theft | Short access token, refresh token used once |
| Disabled user | Access ends at the next request |
| Sign-out | Token ended on the server, stored answers cleared |
| Camera and photos | Asked for when first used. Typing a code always works without them |

## Plans

| Ability | Starter | Growth |
|---|---|---|
| Items, variants, packs, photo | Yes | Yes |
| Receiving with or without an order | With an industry that includes purchasing | Yes |
| Photo of the supplier's bill on a receipt | Yes, when the industry includes purchasing | Yes |
| Other files, and the Documents list | No | Yes, when Documents is switched on. The person also needs `documents.document.create` |
| Compulsory purchase orders | No, the plan has no purchase orders | Yes |

The phone shows no purchase or upgrade button. When a module is missing the related action is not shown, and the server refuses it in any case.
