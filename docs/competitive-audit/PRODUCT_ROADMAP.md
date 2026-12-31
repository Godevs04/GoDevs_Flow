# Proposed roadmap

31 December 2026. A proposal: **nothing here has been started, and each stage needs the owner's yes.** No dates are given. Effort (S, M, L, XL) compares items with each other.

P0 essential, P1 growth, P2 difference, P3 later. Numbers of defects are those in [TECHNICAL_DEBT_AND_RISK.md](TECHNICAL_DEBT_AND_RISK.md).

## Stage 1: figures an owner can trust (P0)

| Item | Problem | Solution | What the shop gains | Income or loyalty | Needs | Effort | Risk | Tests |
|---|---|---|---|---|---|---|---|---|
| Correct stock and its value | Defects 1, 2, 3 | Count against stock at the moment of counting; one rule for the average after every movement | Stock and profit are right | Keeps customers | Nothing | M | High: touches every purchase. Past values stay | Random movements against the books |
| Lawful invoice numbers | Defect 4 | Shorter standard for new shops, warning for others | Bills the GST portal accepts | Trust of accountants | Nothing | S | Low | Every pattern, every branch code |
| Correct input GST | Defect 5 | No input GST without a supplier GSTIN, with a clear line on the receipt | No wrong claims | Trust | Accountant's yes | S | Medium | With and without GSTIN |
| GST rates of today | 40 percent missing; shoes and clothes depend on the price | New list; rule "up to 2,500: 5, above: 18", decided on the price after discount | Correct bills in a shoe shop | Needed for Footwear | Accountant's yes | M | Medium | Around 2,500, with discount and return |
| Small corrections | Defects 6, 7, 8, 10 | As described there | Fewer surprises | Keeps customers | Nothing | S each | Low; 8 touches sign-in | One each, first |

## Stage 2: easy to move in, ready to sell (P0)

| Item | Problem | Solution | What the shop gains | Income or loyalty | Needs | Effort | Risk | Tests |
|---|---|---|---|---|---|---|---|---|
| Opening dues and lists | Old dues cannot be entered | Import of customers, suppliers and dues, with preview | Can start with its real figures | **More trials become customers** | Stage 1 | M | Medium: posts to the books | Totals against the books |
| Spend points and store credit | Earned but useless | Two payment choices on web and phone | Reason to return | Loyalty | Nothing | S | Low | Split payments, returns |
| Phone app in the stores | Not released | Real phone tests, new builds, review | Billing without a computer | Growth is sold with it | Two phones, new builds | M | Store review | Device test plan |
| Prove payment | Never used with real money | One payment, one refund, then open it | Can pay by itself | **Income** | Owner | S | Low | Real, small amount |
| Safe operation | Free server, backup by hand, no alarm | Nightly backup on, file copy, alarm; paid server when customers pay | Always open | Avoids losses | Money decision | S | Low | Restore from backup |
| Trial in one shoe and one dairy shop | Nobody outside has used it | The prepared checklists | Real problems found | First references | A shop | S | Low | The checklist |

## Stage 3: reasons to choose us (P1)

| Item | Problem | Solution | What the shop gains | Income or loyalty | Needs | Effort | Risk | Tests |
|---|---|---|---|---|---|---|---|---|
| Dealer functions in live Growth | Built, not offered | Owner opens it | Wholesale shoes, FMCG | New customers | Stage 1, owner | S | Medium | Existing tests, one real dealer |
| Bills and reminders by WhatsApp | Sent by hand | Server sends with the customer's consent | Money comes in faster | Paid use | Provider, cost per message | M | Consent rules | Pretended provider |
| Due dates and overdue dues | No due date on bills | Date, ageing, reminder, optional stop | Fewer bad debts | Wholesale | Nothing | M | Medium | Ageing around the date |
| Salesperson, target, commission | No choice at the till | Choice, monthly report | Staff sell more | Wanted by shoe and clothes shops | Nothing | M | Low | Returns lower commission |
| Count with the phone camera | Paper lists | Scan, difference list, approve | A count in an evening | Difference to billing apps | Stage 1 | M | Low | Several people at once |
| Change many prices | One by one | Import that updates, preview, start date | No typing item by item | Loyalty | Nothing | M | Medium | Undo, MRP |
| GSTR-1 file, e-way file, Tally file | Typed again by the accountant | Files in the official form first; e-invoice through a provider after | Accountant recommends us | **Strong selling point** | Accountant, provider | L | High: rules change | Official test tools |
| Excel, PDF and a daily mail | CSV only | Export; evening summary to the owner | Owner sees the day at home | Loyalty | Nothing | M | Low | Large reports |
| Own second step at sign-in, invitations, devices | Password only | Code by app or mail; invite link | Safer | Trust | Nothing | M | Locked out owners | Recovery |
| Receipt printer without a window | Print window at each bill | Small print helper | Faster till | Loyalty | Real printers | M | Many models | Three common models |
| Freight in cost, bill after goods, stock level per branch | Margin and reorder are rough | Charges on receipt; two documents; level per place | True margin | Growth | Stage 1 | L | High | Random test again |

## Stage 4: hard to copy (P2)

Billing without internet (XL) · dealer orders by a link, without installing anything (L) · visit plan and van sales (L) · trade schemes (L) · gift vouchers (M) · one marketplace link (L) · card machine and UPI confirmation (L) · matching with GSTR-2B (L) · suggested transfers between branches (M) · seasons and clearance (M) · wider public API (M).

## Stage 5: only when customers ask (P3)

Bins and racks, RFID, self-checkout, franchise royalties, factory planning, cost centres, AI forecasts, biometric devices.

## Order and dependencies

```
Stage 1 figures → Stage 2 opening dues, trials, stores → Stage 3 dealers, GST files → Stage 4
                 ↘ price list and sales order opening only after stage 1
Paid server and backup: any time, before the first paying customer
```

## Next release, as proposed

**Stage 1 as one release**, with spending of points and store credit added because it is small. No new plan, no price change. A database change is likely only for the GST price rule; it would be shown, rehearsed on a copy and approved separately.
