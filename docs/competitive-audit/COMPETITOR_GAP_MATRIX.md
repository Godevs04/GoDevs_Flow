# LOGIC ERP and GoDevsFlow, function by function

31 December 2026. LOGIC ERP was studied only from public pages; nobody used its software or contacted the company.

## How far each statement about LOGIC ERP can be trusted

| Mark | Meaning |
|---|---|
| **Adv** | Advertised on its website. Not proof that it works as described |
| **Demo** | Shown step by step in its own help pages ([kb.logicerp.com](https://kb.logicerp.com)) |
| **Ind** | Confirmed by an independent source. Only prices of reviews and app ratings reach this level; **no function was independently verified** |
| **Unk** | Not found, or unclear |

Verdicts: **Competitive**, **Near competitive**, **Partial**, **Significant gap**, **Unknown**, **Not relevant** (for our customers).
Priority: P0 essential, P1 growth, P2 differentiation, P3 later. Effort: S, M, L, XL, relative to each other, not days.
Our status comes from [CURRENT_IMPLEMENTATION_MATRIX.md](CURRENT_IMPLEMENTATION_MATRIX.md); the numbers in brackets are its rows.

## Selling and billing

| Feature | Why a shop wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Counter billing with barcode | Speed at the till | Adv [1] | COMPLETE (F1, F2) | None found | Competitive | - | - |
| Offers: buy X get Y, combos, hours | More items per bill | Adv [1][2] | COMPLETE (F27) | None found | Competitive | - | - |
| Returns and size exchange | Daily work in shoes and clothes | Adv [2][3] | COMPLETE (F21, F22) | None found | Competitive | - | - |
| Cashier shift and drawer | Stops cash losses | Adv [2] | COMPLETE (F19), but differences do not reach the books (F20) | Post cash short or over | Near competitive | P1 | S |
| Loyalty points and store credit | Repeat customers | Demo | PARTIAL: earned, cannot be spent on any screen (F14, H9) | Two payment choices at the till | Partial | P0 | S |
| Gift vouchers | Festive sales | Demo | MISSING (H12) | Voucher with balance | Significant gap | P2 | M |
| Salesperson on the bill, targets, commission | Shops pay staff on sales | Adv [1][4] | PARTIAL: the server stores it, the till has no choice (F29) | Choice, target, commission report | Significant gap | P1 | M |
| Billing without internet | Power and network cuts | Adv [2] | MISSING (F26) | Offline till with safe numbering | Significant gap | P2 | XL |
| Bill by WhatsApp or SMS | Saves paper, brings customers back | Adv [2] | PARTIAL: phone shares a PDF by hand (F36) | Sending by the server | Significant gap | P1 | M |
| Card machine and UPI confirmation | No typing mistakes | Adv [1] | MISSING (F34, F35) | One provider first | Significant gap | P2 | L |
| Silent receipt printing, drawer opening | Queue at the till | Adv [2] | PARTIAL: browser print only (F17) | Small print helper | Partial | P1 | M |
| Self-checkout | Large stores | Adv [1] | MISSING (F38) | - | Not relevant | P3 | L |

## Items, prices and stock

| Feature | Why a shop wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Size and colour grid | Shoes, clothes | Adv [3][5]; from its Professional Plus plan | COMPLETE (C4, F1) in every plan | None found | Competitive | - | - |
| UK, US, EU sizes | Shoes | Adv [5] | COMPLETE (F1) | None found | Competitive | - | - |
| Packs, cartons of mixed sizes | Wholesale shoes | Adv [5] | COMPLETE (C3, C4) | None found | Competitive | - | - |
| Batches and expiry | Food, medicine | Adv [6][7] | COMPLETE (D12) | None found | Competitive | - | - |
| Serial numbers, IMEI, warranty | Electronics | Adv [8] | COMPLETE (D13, F25) | None found | Competitive | - | - |
| Stock count | Finds losses | Demo: by scanning, with a list of differences | **BROKEN** when the shop sells during the count (D6); no scanning, not on the phone (D7) | Correct the sum; count by phone camera | Significant gap | P0, then P1 | S, M |
| Stock value | Profit is wrong without it | Adv | **BROKEN** in two cases (D16, D17) | Correct the average | Significant gap | P0 | M |
| Bins and racks | Large godowns | Demo: phone app | MISSING (D14) | Shelf name on the item first | Significant gap | P3 | L |
| Automatic replenishment | Fewer empty shelves | Demo (2018 note), Adv | PARTIAL: one level per item for the whole business (D9, D10) | Level per branch, suggested transfer | Partial | P1 | M |
| Bulk price change, updating import | Price lists change monthly | Adv, paid add-on | MISSING (C10, C11) | Import that updates, with preview | Significant gap | P1 | M |
| Season, markdown | Clothes and shoes age | Adv [3] | PARTIAL, MISSING (F5, F21) | Season list and clearance report | Partial | P2 | M |
| RFID | Large chains | Adv [1] | MISSING | - | Not relevant | P3 | L |

## Buying

| Feature | Why a shop wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Purchase orders, part receiving | Control of deliveries | Demo (settings) | COMPLETE (E5, E6) | None found | Competitive | - | - |
| Goods first, bill later | Usual in wholesale | Adv | PARTIAL (E7) | Split receipt and bill | Partial | P1 | L |
| Freight in the item cost | True margin | Unk | MISSING (E12) | Charges on the receipt | Unknown | P1 | M |
| Price check against the order | Catches overcharging | Unk | PARTIAL (E8) | Warning on receipt | Unknown | P1 | S |
| Comparing supplier quotes | Larger buyers | Unk: not found | MISSING (E2, E3) | - | Unknown | P3 | M |
| Input tax only from registered suppliers | Correct GST | Unk | **BROKEN** (G31) | Check the supplier's GSTIN | Unknown | P0 | S |

## Wholesale and distribution

| Feature | Why a business wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Dealer price lists | Different prices per dealer | Adv; from its Professional plan | Built; not in live Growth (F4, H7) | Owner's decision on the plan | Near competitive | P1 | S |
| Sales orders, back orders | Reserve stock for dealers | Demo | Built; not in live Growth (F8, F9) | Same decision; edit a confirmed order | Near competitive | P1 | S, M |
| Credit limit | Stops bad debt | Adv [9] | COMPLETE (H4) | None found | Competitive | - | - |
| Stop on overdue dues | Collections | Adv [9] | PARTIAL: bills have no due date (H5, G7) | Due date, ageing, stop | Significant gap | P1 | M |
| Order app for salesmen and dealers | Orders from the road | Demo: Aaptak app | PARTIAL: our phone app takes orders (F12) | Visit plan; order link for dealers | Partial | P2 | L |
| Beats, van sales | FMCG | Demo: van as a stock place | MISSING (F12, F13) | - | Significant gap | P2 | L |
| Trade schemes and claims | FMCG | Adv [9] | MISSING (F14) | Offers for dealer prices first | Significant gap | P2 | L |
| Franchise royalties | Chains | Adv [10] | MISSING (F16) | - | Not relevant | P3 | XL |

## GST and accounts

| Feature | Why a business wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Double-entry books, balance sheet, bank matching | One system | Adv [2] | COMPLETE (G2 to G17) | None found | Competitive | - | - |
| Invoice number form | The law allows 16 characters [11] | Unk | **BROKEN**: the standard number has 20 (F16) | Shorter standard, warning | Significant gap | P0 | S |
| Current GST rates | 5, 18 and 40 percent since 22 September 2025 [12]; shoes 18 percent above 2,500 a pair [13] | Unk | PARTIAL: 40 cannot be chosen, no rate that follows the price (F10) | New list; price rule | Significant gap | P0 | M |
| GSTR-1 file | Monthly filing | Adv; help for returns exists | PARTIAL: summary only (G24) | Portal file | Significant gap | P1 | L |
| E-invoice | Needed above 5 crore turnover [14] | Demo: three modes | MISSING (G27) | Through a licensed provider (paid) | Significant gap | P1 | L |
| E-way bill | Goods above the limit | Demo | PARTIAL: number typed by hand (G28) | File or provider | Significant gap | P1 | M |
| Matching with GSTR-2B | Input tax claims | Adv only | MISSING (G26) | Import and match | Significant gap | P2 | L |
| Opening dues | Needed to move from other software | Unk | MISSING (G5) | Import of dues | Significant gap | P0 | M |
| Tally export | The accountant's tool | Unk | MISSING (G30) | Voucher file | Unknown | P1 | M |
| Cost centres, post-dated cheques | Larger firms | Adv | MISSING (G19) | - | Partial | P3 | M |

## Customers, staff, reports, links

| Feature | Why a business wants it | LOGIC ERP | GoDevsFlow | Gap | Verdict | Prio | Effort |
|---|---|---|---|---|---|---|---|
| Campaigns and segments | Brings customers back | Adv, through partners | MISSING (H15, H16) | Due and birthday messages first | Significant gap | P2 | M |
| Payroll with PF and ESI | One system | Adv, paid add-on (19,700 a year) | COMPLETE (I7), no filing files (I9) | Not in live Growth | Near competitive | P1 | S |
| Biometric attendance | Larger shops | Unk | MISSING (I2) | - | Unknown | P3 | M |
| Number of reports | Owners want answers | Adv: 400 and more | About 35 on phone and web (N7) | Excel, PDF, by mail | Partial | P1 | M |
| Reports by mail | Owner is not in the shop | Adv, paid add-on | MISSING (J14) | Daily summary | Significant gap | P1 | S |
| Phone app for the owner | Look from anywhere | Adv; its app: 3.7 from 9 ratings (Ind) | Wide app, not in the stores (N) | Release | Near competitive | P0 | M |
| Phone app for billing | Small shops without a computer | Adv, paid add-on from 17,050 a year | COMPLETE (N1), in Growth | Release | Near competitive | P0 | M |
| Online shops and marketplaces | More sales channels | Adv: Shopify, Amazon, Flipkart and more | MISSING (M4); own shop without online payment (M3) | One link first | Significant gap | P2 | L |
| Public API | Links to other tools | Adv | PARTIAL: mostly reading (M1) | Orders and stock | Partial | P2 | M |
| AI forecasts | Promise more than need | Adv only | MISSING (J16) | - | Unknown | P3 | L |

## Where we are ahead, on what is published

| Point | LOGIC ERP | GoDevsFlow |
|---|---|---|
| Several branches | From Enterprise Basic, 10,162 rupees a month [4] | 5 branches in Growth, 1,999 a month |
| Start without a salesperson | A demo for 15 days, plus "Buy now" | Own sign-up, 14 days, ready for the trade in minutes |
| Size and colour grid | From Professional Plus, 2,362 a month [4] | Every plan |
| Phone billing | Paid add-on | Part of Growth |
| Clear limits | No user limits published | Published for every plan |

Prices are before tax. LOGIC's are monthly amounts billed yearly; ours are for paying monthly. What its limits are is unknown, so the prices are not fully comparable.

## Sources

Read on 31 December 2026: [1] [retail POS pages](https://www.logicerp.com/retail/pos/apparel) · [2] [billing software](https://www.logicerp.com/solutions/billing-software) ·
[3] [garment ERP](https://www.logicerp.com/erp/garment-erp-software) · [4] [cloud prices](https://www.logicerp.com/solutions/logiccloud) ·
[5] [shoe distribution](https://www.logicerp.com/distribution/apparel-and-footwear-distribution-software) · [6] [supermarket](https://www.logicerp.com/solutions/supermarket-software) ·
[7] [medicine distribution](https://www.logicerp.com/industries/distribution/pharma-distribution-software) · [8] [electronics](https://www.logicerp.com/retail/electrical-and-electronics-retail-software) ·
[9] [FMCG distribution](https://www.logicerp.com/industries/distribution/fmcg-distribution-software) · [10] [franchise](https://www.logicerp.com/industries/retail/franchise-management-software) ·
[11] [CGST Rule 46](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html) · [12] [GST rates](https://vyaparapp.in/blog/new-gst-rates/) ·
[13] [GST on footwear](https://busy.in/gst-rates/footwear.md) · [14] [e-invoice limit](https://tallysolutions.com/gst/e-invoicing-limit-india/)

Reviews: [SoftwareSuggest](https://www.softwaresuggest.com/logic-erp) 4.4 of 5 from 24 reviews, with complaints about slow support and thin documentation.
12 to 14 are articles of software companies, not official texts: an accountant should confirm them.
