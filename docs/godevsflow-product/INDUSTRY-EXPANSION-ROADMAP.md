# Industry expansion roadmap

An industry is **ready** only when a real business of that type has done its daily work in it. A label or a module switch is not a solution. Existing packs stay available to current users; only ready industries are marketed.

## What an industry experience is

A versioned template, stored as data and applied at signup:

modules · dashboard · menu · roles · words · tax and numbering defaults · extra accounts · document templates · workflows and notifications · setup steps · sample data.

- Applying it twice changes nothing. Updates never overwrite customer changes ([CUSTOMIZATION-STUDIO](CUSTOMIZATION-STUDIO.md)).
- One organisation may use several; the first is included and the rest are add-ons.
- The three places where web code checks the industry name are replaced by template settings.
- Every industry ships on web and mobile together.

## Launch industries (P1)

**Status, 23 December 2026:** built and tested locally with sample data. None is *ready* by the rule above until a real shop has used it, so `INDUSTRY_PACKS_READY` stays off and the website does not advertise them.

### Retail and boutiques

| Item | Definition |
|---|---|
| Business | 1 to 5 shops, up to about 25 staff |
| People | Owner, store manager, cashier, tailor |
| Day | Open shift, bill by barcode, exchange, alteration, receive stock, close shift |
| Dashboard | Sales against yesterday, average bill, margin, best and slow items, size gaps, dues |
| Roles | Owner, manager, cashier, stock keeper, accountant |
| Words | "Bill", "Design", "Size", "Colour" |
| Compliance | GST invoice, HSN, return by credit note |
| Exists | Variants, POS, returns, loyalty, alterations |
| Built in P1 | Barcode labels, exchange in one step, import, offers |
| Still to build | Nothing for launch; a pilot shop |
| Known limits at launch | No gift cards, no offline billing |

### Small supermarkets and grocery

| Item | Definition |
|---|---|
| Business | 1 to 3 stores, up to 10,000 items |
| People | Owner, supervisor, cashier, receiver |
| Day | Fast billing, weighed items, receive, check expiry, reorder, close shift |
| Dashboard | Bills per hour, basket value, expiring stock, low stock, department sales |
| Words | "Item", "Department", "Loose item" |
| Compliance | GST, MRP. Weights-and-measures labelling needs specialist review |
| Exists | Weighed barcodes, batches, expiry, reorder level |
| Built in P1 | Department report, reorder suggestions, import, packs (case and packet), offers, MRP limit |
| Still to build | Nothing for launch; a pilot shop |
| Known limits | No direct scale connection |

### Electronics and appliances

| Item | Definition |
|---|---|
| Business | 1 to 5 shops |
| People | Owner, salesperson, technician, cashier |
| Day | Sell with serial number, issue warranty, book repair, claim, collect dues |
| Dashboard | Sales by brand, warranty ending, open repairs, ageing stock |
| Words | "Serial / IMEI", "Warranty", "Job" |
| Compliance | GST invoice with serial numbers |
| Exists | Serials, warranty lookup, repair jobs |
| Built in P1 | Warranty card print, supplier claim tracking |
| Still to build | Trade-in value on a bill, after an accountant's answer (decision 34) |
| Known limits | No finance-company link, no service contracts |

## Expansion (P2)

Each needs its own one-page definition in the format above, checked with at least two real businesses, before work starts.

| Order | Industry | Shared capability it needs | Own work |
|---|---|---|---|
| 1 | Restaurants | Order channels | Apply service charge (accepted but ignored today), QR menu |
| 2 | Wholesale | Sales orders, price lists, units | Salesman and route |
| 3 | Pharmacy | Units, reminders | Registers; **regulatory review** |
| 4 | Salon and spa | Booking, reminders | Online booking page |
| 5 | Workshops | Booking, contracts, reminders | Service reminders |
| 6 | Professional services | CRM, recurring billing | Hourly billing |
| 7 | Education, coaching | Recurring billing, portal | Parent view |
| 8 | Small hotels | Booking | Seasonal rates; channel link later |

## Advanced verticals (P4)

| Industry | Deeper work |
|---|---|
| Manufacturing | Planning, multi-level materials, job work, full costing |
| Healthcare | Labs, insurance, digital health records; **specialist review required** |
| Construction | Bill of quantities, measurement book |
| Logistics | Tracking, rate contracts, toll and hired vehicles |
| Real estate | Rentals, project rules; **legal review** |
| Agriculture | Livestock, producer groups |
| E-commerce | Marketplaces, couriers (online payment itself comes in P2) |
| Franchise | Central catalogue and prices, royalty, group reports |

## Shared capabilities, built once

| ID | Capability | Reuses | First users | Phase |
|---|---|---|---|---|
| CAP-1 | Units and conversion | Quantity in thousandths | Supermarket | P1 |
| CAP-2 | Offers and price lists | Two price tiers, offer price | Retail, supermarket | P1 simple, P2 full |
| CAP-3 | Labels and barcodes | Print designer | Retail, supermarket | P1 |
| CAP-4 | Sales orders | Quotations, reservations, challans | Wholesale | P2 |
| CAP-5 | Bookings | Three separate calendars become one | Salon, workshop | P2 |
| CAP-6 | Recurring billing and contracts | Invoicing, schedules | Services, education | P2 |
| CAP-7 | CRM pipeline | Real-estate leads | Services | P2 |
| CAP-8 | Customer reminders | Delivery adapters | All | P2 |
| CAP-9 | Supplier claims and workflows | Purchase returns | Electronics | P1 basic |

Older pack-specific versions are moved over without losing data, then removed.

## Clean-up that goes with this

- Education, real estate, agriculture and projects declare the billing modules they use.
- The credit-limit override moves from the wholesale pack to sales.
- Pharmacy and electronics routes leave the retail module; addresses stay the same.

## Checklist to call an industry ready

Definition approved · template works on a fresh business · daily workflow tested end to end on web and phone · money and stock tests pass · two real businesses used it for two weeks · help articles written · limits listed publicly · specialist review where regulated.
