# What is built

Status words: **Existing** worked before and is used as it was. **Extended** is an existing part that can do more. **New** was built
now. **Not built** is said plainly.

## 1. Footwear, retail and wholesale

| Point of the brief | Status | How it works |
|---|---|---|
| Style with article number, brand, kind, group, upper, sole, season | New | Kept with the item as checked fields; shown on web and phone |
| Sizes in UK, US, EU, CM; colour; own SKU, barcode, price, MRP, cost and stock for each size | Extended | Each size is an item of its own. Codes read like `RUN-BLK-07` |
| Width and finish | Extended | Further attributes; up to four for a style. Also in the import and the downloaded list |
| One size system for a style and all its sizes | New | Kept with the style from its first size on. A new usual system in the settings does not change it; a correction on the style goes to all its sizes, and no number is converted |
| Size table to make, price, order, receive, bill and count | New | One table of colours by sizes, in each of these places |
| Import and export with sizes | New | One row for each size; rows of one name become one style. The list can be downloaded |
| Copy a style | New | With its sizes, without stock |
| Archive and search by size, colour, article number, barcode | Extended | |
| Pictures | Extended | Up to eight for a style or a size, several in one step, in any order |
| Labels with colour and size | Extended | Three paper sizes; quantities from the size table |
| Usual mixes of a carton | New | For example 6 to 10 as 1, 2, 3, 2, 1; fills the size table when ordering and receiving |
| Stock by branch: free, held, quarantine, on the way | Extended | From the one stock ledger |
| Order, approve, part delivery, shortage, refused goods, bill, amount owed | Extended | 5, 10, 20, 15, 10 ordered and 5, 10, 18, 15, 8 delivered leaves 2 and 2 open |
| More delivered than ordered | Existing | Refused on that order; received on its own |
| Billing by scan or by size, stock of other branches | Extended | The billing screen keeps its form |
| Size exchange on the original bill, price difference both ways | Extended | The original bill is never changed |
| State of returned goods: good, damaged, to be checked | New | "To be checked" goes to quarantine and cannot be sold |
| Return rules: days, reasons, ways to pay back, other branch | New | In Settings, part "Returns, dates and sizes". Going beyond them needs a right |
| Price lists with one price for each item | New | Growth. On Starter every call is refused |
| Dates, quantity steps, category discounts, smallest order, versions, dealer classes, back orders, dealer reports | New | Professional: [advanced wholesale](../professional-wholesale/02-ADVANCED-WHOLESALE.md) |
| Sales orders with held stock and part delivery | New | Growth. On Starter every call is refused |
| Credit limit, amounts owed, delivery papers | Existing | A delivery checks the limit like any bill |
| Transfer: ask, agree, send, receive with missing or damaged goods | Extended | The direct transfer still works |
| Offers | Existing | |
| Reports: sizes, colours, size curve, age of stock, margin, returns, wholesale against retail, suppliers | New | |

## 2. Dairy and packaged foods

| Point of the brief | Status | How it works |
|---|---|---|
| Manufacturer, net content, storage advice, shelf life, FSSAI number of 14 digits | New | The form of the number is checked, not whether it is valid. The software claims nothing about food law |
| Each pack size an item of its own | Existing | Weight and volume are never converted into each other |
| Price for a kg or a litre on labels | New | |
| Batches with packing, best-before and expiry date, and supplier | Extended | The expiry date is worked out from the shelf life when it is left empty |
| Receive without an order | Existing | |
| Goods too close to their date at the door | New | Refused below the days you set; a manager can take them |
| First expired, first sold | Existing | Suggested as good practice, not called a law |
| Expired, recalled or kept-back batch cannot be sold | Extended | Also not when it is chosen by hand |
| Recall: where it came from, who bought it | New | |
| Quarantine: put back, write off, send back to the supplier | New | Deciding needs its own right |
| What expires soon | Extended | On the home page and under Batches & expiry, web and phone; notices in the app and by mail, once for each batch and step |
| Reports: batches, losses, bought against sold, expiring | New and existing | |
| Processing, recipes, raw milk | Not built, as asked | |

## 3. Screens

| | Website | Phone app |
|---|---|---|
| Styles, size table, details, copy | Yes | Yes; copy, import and download on the web only |
| Billing by size | Yes | Yes |
| Ordering and receiving by size, dates, refused goods | Yes | Yes |
| Return with states, exchange for another size, bill of another branch | Yes | Yes |
| Transfers in steps, with counting | Yes | Yes |
| Quarantine, batches, recall | Yes | Yes |
| Sales orders: take, confirm, deliver, end | Yes | Yes |
| Price lists: keep | Yes | Yes |
| Usual mixes: keep | Yes | Used, but changed on the web only |
| Trade settings | Yes | Used, but changed on the web only |
| Reports | Yes | Yes |

The phone app never books money without the server. A lost reply is sent again with the same key, so nothing is booked twice.

## 4. Onboarding

Both trades have the status `pilot`. They are not on the public list, a direct request is refused, and TeamGoDevs can open each one in the
console. A business that joins then gets the groups, roles, words, first steps and reports of its trade. Existing businesses
keep their trade and settings; changing the trade shows first what would change.
