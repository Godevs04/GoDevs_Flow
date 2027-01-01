# Trades: what is asked, what we have

State of 31 December 2026. It covers the 35 trades of the programme and Dairy, which we added. **No trade was opened or closed for this paper.** IDs lead to the [tracker](COMPETITIVE_FEATURE_TRACKER.md).

## How to read it

- **Named on LOGIC ERP's page** means advertised. The words were searched in the text that belongs to that page alone. It is not proof that the function works, nor that a missing word means a missing function.
- Functions named on nearly every page are left out of the tables: offers, loyalty, online shops, reorder, several branches, phone app, and mostly e-invoice and e-way bill.
- The pages for hardware, auto parts and pharmacy ERP repeat one long common text about factories. What stands only there is left out.
- **Ours** was read in our code. Depth and tests: [trade assessment](../competitive-audit/INDUSTRY_EXPANSION_ASSESSMENT.md).
- **Proposal** needs the owner's yes, like every opening of a trade.

| State of a trade with us | Meaning |
|---|---|
| Open, own setup | Can be chosen on live, with screens and words of the trade |
| Can sign up, general setup | The shop can use the common functions; nothing is prepared for it. Kinds without an entry of their own choose "retail" or "other" |
| Module built, not on sale | The code and some tests exist; customers cannot buy it |

No trade has been tried by a real shop yet. That includes the open ones.

## Retail

| Trade | Page | Named on the page | State | Ours | Missing | Proposal |
|---|---|---|---|---|---|---|
| Apparel and garments | [R1](https://www.logicerp.com/retail/apparel-retail-software) | size and colour, gift vouchers, salesman/commission, franchise, season | **Open**, own setup | Size and colour, exchange, alterations, offers | IND-20, IND-21, POS-29, IND-23 | Improve, stage 4 |
| Footwear | [R2](https://www.logicerp.com/retail/footwear-retail-software) | size and colour, season | **Open**, own setup | UK, US, EU and cm sizes, colour, width, cartons of mixed sizes, exchange, price-dependent GST | IND-05, IND-21, POS-29, a real shop | **First**, stage 4 |
| FMCG and general store | [R3](https://www.logicerp.com/retail/fmcg/general-stores-retail-software) | batch and expiry, weighing scale, franchise, season | Can sign up, general setup | Batches, expiry, MRP limit, units and cases, offers, fast billing (as small supermarket) | ITM-07, POS-17, POS-26 | With supermarket |
| Supermarket and grocery | [R4](https://www.logicerp.com/retail/fmcg/hypermarkets-retail-software) | batch and expiry, weighing scale, bundles, season | **Open**, own setup | Weighed items, departments, expiry, reorder, busy hours | ITM-07, POS-17, POS-26 | Improve, stage 4 |
| Dairy and packaged food (ours, no page of its own) | – | No own page found | **Open**, own setup | Batches, shelf life, quick receiving, losses, recall | A real shop | Second, stage 4 |
| Pharmacy | [R5](https://www.logicerp.com/retail/pharma-and-healthcare/pharmacy-retail-software) | batch and expiry, salesman/commission, prescription/schedule H, substitute | Can sign up, general setup | Batches, first to expire goes first, prescription needed for scheduled medicines | IND-26, legal check | Improve, stage 4 |
| Electrical and electronics | [R6](https://www.logicerp.com/retail/electrical-and-electronics-retail-software) | size and colour, serial/IMEI, warranty, service/repair, bundles, season | **Open**, own setup | Serial number and IMEI, warranty, repairs, supplier claims | POS-41, POS-42 | Improve, stage 4 |
| Lifestyle and fashion | [R7](https://www.logicerp.com/retail/lifestyle-and-fashion-retail-software) | size and colour, service/repair, season | Can sign up, general setup | As apparel | As apparel | With apparel |
| Cosmetics and beauty | [R8](https://www.logicerp.com/retail/lifestyle-and-fashion/beauty-and-cosmetics-retail-store-software) | batch and expiry, season | Can sign up, general setup | Batches, expiry, variants, offers | CRM-09, IND-23 | With lifestyle |
| Jewellery (the page is about fashion jewellery) | [R9](https://www.logicerp.com/retail/lifestyle-and-fashion/fashion-jewelry-retail-store-software) | gift vouchers, bundles, season | Can sign up, general setup | Items, variants, barcode | For gold: weight, purity, making charge, daily rate: nothing built | Fashion jewellery with lifestyle. **Gold: defer**, needs its own study |
| Home decor and furniture | [R10](https://www.logicerp.com/retail/lifestyle-and-fashion/home-decor-and-furniture-retail-store-software) | size and colour, gift vouchers, franchise, season | Can sign up, general setup | Items, quotations, orders with stock kept, delivery notes | POS-42, delivery dates | Defer |
| Food and beverages, restaurant | [R11](https://www.logicerp.com/retail/food-and-beverage-retail-software) | batch and expiry, gift vouchers, restaurant/KOT, recipe/formula | Module built, not on sale | Tables, kitchen tickets, recipes, food cost, split bill | Kitchen printers, delivery platforms, phone screens | Defer |
| Wellness, spa, salon | [R12](https://www.logicerp.com/retail/wellnessandsalon) | batch and expiry, gift vouchers, salesman/commission, appointment, bundles, season | Module built, not on sale | Calendar, packages, memberships, commission | IND-30, CRM-14 | Stage 4, last |
| Hardware, paints, building materials | [R13](https://www.logicerp.com/erp/hardware-and-paints-erp-software) | batch and expiry, gift vouchers, salesman/commission | Can sign up, general setup | Units, variants, credit customers, quotations | Paint mixing, cut lengths: not studied | Stage 4, after a talk with a shop |
| Mobile phones and accessories | [R14](https://www.logicerp.com/retail/electrical-and-electronics/mobile-phone-and-accessories-retail-software) | serial/IMEI, warranty, service/repair, traceability, season | **Open**, own setup | As electronics | POS-41 | With electronics |
| Auto parts | [R15](https://www.logicerp.com/erp/auto-parts-erp-software) | batch and expiry, service/repair, gift vouchers, salesman/commission | Can sign up, general setup | Items, part numbers as code; the workshop module knows vehicles | Which part fits which vehicle: nothing for a shop | Stage 4, late |

## Distribution and wholesale

One wholesale module serves all ten: dealer prices, orders with stock kept, back orders, credit limit, dispatch, returns. **It is built and tested, but in no plan that is on sale.** That is the owner's decision.

| Trade | Page | Named on the page | Ours | Missing | Proposal |
|---|---|---|---|---|---|
| FMCG | [D1](https://www.logicerp.com/industries/distribution/fmcg-distribution-software) | batch and expiry, salesman/commission, e-invoice, e-way, credit limit, beat/route, van sales, claims, dealer/salesman app, bin/rack | Dealer prices, orders, credit limit, dispatch, batches | IND-12, IND-13, IND-14, CRM-05, ACC-28 | Stage 3, after the core |
| Pharmacy | [D2](https://www.logicerp.com/industries/distribution/pharma-distribution-software) | batch and expiry, salesman/commission, prescription/schedule H, e-invoice, credit limit, claims, dealer/salesman app, bin/rack, recipe/formula | As above, batches and expiry | IND-14, legal check | After FMCG |
| Apparel and garments | [D3](https://www.logicerp.com/distribution/readymade-garments-distribution-software) | size and colour, salesman/commission, e-invoice, dealer/salesman app, bin/rack, job work, quality check, shade | Size grid orders, dealer prices, back orders | IND-08, IND-22, CRM-05 | Stage 3 |
| Footwear | [D4](https://www.logicerp.com/distribution/apparel-and-footwear-distribution-software) | size and colour, salesman/commission, e-invoice, e-way, credit limit, beat/route, dealer/salesman app, bin/rack, quality check, season | As apparel, cartons of mixed sizes | IND-08, IND-11, CRM-05 | **First in stage 3** |
| Textile | [D5](https://www.logicerp.com/distribution/textile-distribution-software) | size and colour, salesman/commission, e-invoice, dealer/salesman app, bin/rack, season, shade | Units, colours | Rolls and cut lengths with own number: nothing built | Defer |
| Electrical and electronics | [D6](https://www.logicerp.com/distribution/electrical-and-electronics-distribution-software) | serial/IMEI, warranty, e-invoice, credit limit, claims, bundles, season | Serial numbers, warranty, supplier claims, dealer prices | IND-14, CRM-05 | Stage 3, later |
| Lifestyle and fashion | [D7](https://www.logicerp.com/distribution/lifestyle-and-fashion-distribution-software) | size and colour, salesman/commission, e-invoice, e-way, credit limit, beat/route, claims, dealer/salesman app, bin/rack, bundles, season | As apparel | As apparel | With apparel |
| Auto parts | [D8](https://www.logicerp.com/distribution/auto-parts) | batch and expiry, serial/IMEI, warranty, service/repair, salesman/commission, vehicle fit, e-invoice, e-way, credit limit, beat/route, dealer/salesman app, bin/rack, season | Dealer prices, orders | Vehicle fit | Defer |
| Wholesale grocery | – | No own page found | As FMCG | As FMCG | With FMCG |
| Several godowns or companies | [D10](https://www.logicerp.com/industries/distribution) | batch and expiry, serial/IMEI, salesman/commission, beat/route, claims, secondary sales, bin/rack | Several branches and godowns, transfers, goods on the way | ORG-12, STK-05 | After the architecture is approved |

## Manufacturing

One factory module, basic: a parts list of one level, work order, issue of material, output, rejects, checks, cost per operation, cost of the finished goods. One test covers it. Missing for all ten: IND-40 planning, IND-41 capacity, IND-42 tracing, IND-22 outside work. **Proposal for all: stage 5, and only when customers ask.**

| Trade | Page | Named on the page | What this trade needs on top |
|---|---|---|---|
| Apparel | [M1](https://www.logicerp.com/manufacturing/apparel-manufacturing-software) | bill of materials, quality check, bundles, shade | Outside work, sizes in one order |
| Garments | [M2](https://www.logicerp.com/manufacturing/garments-manufacturing-software) | size and colour, bill of materials, planning (MRP), job work, quality check, work in progress, costing, cutting/stitching, bundles, season, shade | Outside work, sizes in one order |
| Footwear | [M3](https://www.logicerp.com/manufacturing/footwear-manufacturing-software) | size and colour, bill of materials, planning (MRP), quality check, bundles | Leather and soles by size, outside work |
| Textile | [M4](https://www.logicerp.com/manufacturing/textile-manufacturing-software) | bill of materials, planning (MRP), quality check, bundles, season, shade | Rolls, shades, outside dyeing |
| FMCG | [M5](https://www.logicerp.com/manufacturing/fmcg-manufacturing-software) | batch and expiry, bill of materials, planning (MRP), quality check, recipe/formula, traceability | Recipe by batch, tracing |
| Food and beverages | [M6](https://www.logicerp.com/manufacturing/food-and-beverages-manufacturing-software) | batch and expiry, bill of materials, planning (MRP), quality check, recipe/formula, traceability | Recipe by batch, tracing, yield |
| Electrical and electronics | [M7](https://www.logicerp.com/manufacturing/electrical-and-electronics-manufacturing-software) | serial/IMEI, warranty, bill of materials, planning (MRP), quality check, work in progress, traceability | Serial numbers of parts, tests |
| Auto parts | [M8](https://www.logicerp.com/manufacturing/auto-parts) | serial/IMEI, warranty, bill of materials, planning (MRP), quality check | Serial numbers, tests |
| Pharmacy (page on pharmacy ERP) | [M9](https://www.logicerp.com/erp/pharma-erp-software) | batch and expiry, prescription/schedule H, bill of materials, planning (MRP), job work, quality check, recipe/formula, work in progress, costing | Tracing, release by a quality person, legal check |
| General, piece and process | [M10](https://www.logicerp.com/industries/manufacturing) | service/repair, bill of materials, planning (MRP), job work, quality check, recipe/formula, work in progress, costing, traceability, bundles | Several levels, planning, capacity |

## What is shared, what is special

| Kind | Trades |
|---|---|
| **Common functions are enough**, with a prepared setup | FMCG, lifestyle, cosmetics, fashion jewellery, home decor, mobile phones |
| **Common functions and a few special ones** | Footwear, apparel, supermarket, dairy, electronics, pharmacy, hardware, auto parts, all wholesale trades |
| **Own way of working** | Restaurant, salon, textile rolls, gold jewellery, every factory |

## Legal duties, separate from any competitor

To be confirmed by an accountant or lawyer before a trade is offered. This list is a reminder, not legal advice.

| Trade | Points to check | With us |
|---|---|---|
| All registered shops | Form of the invoice number, rates since 22 September 2025, HSN summary, GSTR-1 | Number and rates done; files open (ACC-24, ACC-29) |
| Larger firms | E-invoice above the turnover limit, e-way bill above the value limit | Number typed by hand (ACC-27, ACC-28) |
| Shoes and clothes | GST rate depends on the price of a piece | Done; the range from 2,625.01 to 2,950 with GST included is unclear in law |
| Small shops under composition | No GST on the bill, no input credit | Built, not released (POS-11) |
| Packed goods | MRP, net quantity, dates | MRP limit, batch and dates |
| Pharmacy | Licence, prescription register, scheduled medicines, recall | Prescription check and recall; no own field for the licence number (IND-26). **No sales push before a legal check** |
| Food | Licence number on the bill, expiry, tracing | Batches, expiry and recall; no own field for the licence number |
| Gold jewellery | Hallmark number, weight and purity on the bill | Nothing |

## Sources

LOGIC ERP pages, linked in the tables and read on 31 December 2026. No own page was found for wholesale grocery and for making medicines.
