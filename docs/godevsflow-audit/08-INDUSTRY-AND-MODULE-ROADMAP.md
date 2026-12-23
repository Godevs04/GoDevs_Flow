# 08. Industry and module roadmap

Path prefixes are defined in [report 02](02-REPOSITORY-INVENTORY.md).

**Classes**

- **Core-ready**: common modules cover daily work.
- **Configuration-ready**: the pack covers daily work for a small business; it needs setup defaults, not new modules.
- **Requires new modules**: a needed module is absent.
- **Requires significant domain-specific functionality**: deep specialist or regulated work is absent.
- **Future roadmap candidate**: not worth pursuing now.

Classes are the auditor's judgement from code and assume the defects in [report 07](07-SECURITY-AND-PERFORMANCE-AUDIT.md) are fixed. No pack has been tried by a real business.

## Classification

| Industry | Works today | Main gaps | Class |
|---|---|---|---|
| Restaurant, food service | Tables, kitchen orders and display, split bills, recipes, food cost (`API/restaurant/restaurant.routes.ts:324`) | Swiggy and Zomato, riders, QR ordering; service charge is ignored | Configuration-ready (independent outlet) |
| Retail, boutiques | Variants, POS, returns, loyalty, alterations (`API/retail/retail.routes.ts:172`) | Label printing, import, gift cards, exchange flow, promotions | Core-ready |
| Supermarket, grocery | Weighed barcodes, batches, expiry, POS (`API/catalog/catalog.routes.ts:140`) | Replenishment, department reports, schemes, pack-to-unit conversion. The pack adds nothing of its own | Core-ready (small shop); Requires new modules (chain) |
| Wholesale, distribution | Price tier, credit limit, quotations, challans (`API/sales/dispatch.routes.ts:112`) | Sales orders, salesmen and routes, trade schemes, e-invoice, Tally | Requires new modules |
| Pharmacy | Batches, earliest expiry first, schedule drug prescriptions (`API/sales/sales.service.ts:180`) | Strip and tablet units, narcotic register, claims | Configuration-ready |
| Electronics, appliances | Serial numbers, warranty, repairs (`API/retail/retail.routes.ts:246`) | Finance schemes, supplier claims, service contracts, exchange | Configuration-ready |
| Manufacturing | Bills of materials, work orders, issue, output, quality (`API/manufacturing/manufacturing.routes.ts:109`) | Planning, multi-level materials, job work, batches; labour and overhead are not posted to stock value | Requires new modules |
| Healthcare, clinics | Appointments, queue, consultation, prescription, billing (`API/healthcare/healthcare.routes.ts:277`) | ABDM, insurance, lab, admissions | Configuration-ready (small clinic); Requires significant domain-specific functionality (hospital) |
| Salon, spa | Calendar, packages, memberships, commission (`API/salon/salon.routes.ts:134`) | Online booking, client reminders, vouchers | Configuration-ready |
| Automobile, workshops | Vehicles, estimates, parts, job board (`API/automobile/automobile.routes.ts:270`) | Service contracts, automatic reminders | Configuration-ready |
| Construction, projects | Sites, material requests, contractors, running bills (`API/construction/construction.routes.ts:286`) | Bill of quantities, measurement book, client billing against it | Requires new modules |
| Education | Admissions, batches, attendance, fees (`API/education/education.routes.ts:402`) | Exams, timetable, transport, parent access | Configuration-ready (coaching centre); Requires significant domain-specific functionality (school) |
| Hospitality | Reservations, check-in, folio, night audit, housekeeping (`API/hotel/hotel.routes.ts:334`) | Channel manager, seasonal rates, group booking, Form C | Configuration-ready (small hotel) |
| Logistics, transport | Consignments, trips, proof of delivery, freight bills (`API/logistics/logistics.routes.ts:261`) | GPS, FASTag, rate contracts, hired-vehicle settlement | Configuration-ready (small fleet) |
| Real estate | Units, leads, bookings, demands, commission (`API/realestate/realestate.routes.ts:479`) | Rent and lease, RERA, possession | Configuration-ready (developer sales); Requires new modules (rentals) |
| Professional services | Projects, timesheets, milestone bills (`API/projects/projects.routes.ts:282`) | Hourly billing, retainers, sales pipeline. No pack of its own | Requires new modules |
| Agriculture | Plots, crop cycles, harvest, produce sale (`API/agriculture/agriculture.routes.ts:142`) | Livestock, mandi, producer groups | Configuration-ready (single farm); Future roadmap candidate (groups) |
| E-commerce | Shop, cart, stock holds, orders, returns (`API/ecommerce/ecommerce.routes.ts:320`) | Online payment, courier booking, marketplace sync | Requires new modules |

## The "industry experience" today

There isn't one yet. Industry is a label saved at registration.

| Aspect | Changes by industry? | Evidence |
|---|---|---|
| Dashboard | No. 11 general widgets, one default layout | `SHARED/customization/index.ts:466` |
| Navigation | Only through switched-on packs | `API/core/auth.routes.ts:44` |
| Workflows and templates | No. 7 general triggers, no templates | `SHARED/customization/index.ts:323` |
| Reports | Only inside packs | |
| Roles | No. 25 roles for all, so a boutique also gets "Doctor" and "Farm manager" | `SHARED/permissions/system-roles.ts` |
| Terminology | No way to rename anything | |
| Defaults and chart of accounts | No; packs add accounts on first use | `API/accounting/ledger.service.ts` |
| Suggested modules | **Yes**, up to three | `WEB/pages/discover.tsx:23` |
| Mobile | No industry screens | `apps/mobile/src/features/modules.ts` |

Useful foundations: several packs can run together, and hotel and restaurant already share a guest bill. Dashboards, menus, forms, workflows and custom fields are stored as versioned configuration, so an industry template can be **data applied at signup**, not code.

### Industry template (proposed)

One versioned record per industry: modules to switch on in dependency order, dashboard, menu order, roles to create, labels, workflow templates, tax and numbering defaults, extra accounts, sample items and checklist steps. Applying it must be repeatable and must never overwrite a customer's changes.

This suits one codebase. Only two web screens check the industry name today (`WEB/modules/ops/JobsPage.tsx:39`, `WEB/modules/stock/ProductsPage.tsx:120`). Replace those checks with template settings.

## Shared modules to build once

| Capability | Exists in | Unlocks |
|---|---|---|
| Sales orders | Missing | Wholesale, manufacturing, electronics, e-commerce |
| Units and pack conversion | Missing | Pharmacy, supermarket, wholesale |
| Price lists and promotions | Two tiers and one offer price | Retail, supermarket, wholesale |
| Booking and calendar | Services, salon and clinic, separately | Salon, clinic, workshop; later online booking |
| Leads and pipeline | Real estate only | Every service business |
| Recurring billing and contracts | Missing | Services, education, rentals, maintenance |
| Customer reminders by WhatsApp, SMS and email | Staff alerts only | All |
| Vehicles | Workshop and logistics, separately | Both |
| Advances and deposits | Sales and hotel, separately | Hotel, workshop, construction |

## Recommended industry order

The order is a proposal; owner decision 5 in [report 10](10-FINAL-DECISIONS-REQUIRED.md).

| Wave | Industries | Why |
|---|---|---|
| 1 | Retail and boutiques, small supermarket, electronics | Use the common modules; closest to ready |
| 2 | Restaurant, salon, workshop | Complete daily workflow; need a template and a few additions |
| 3 | Wholesale, pharmacy, services | Need sales orders, unit conversion, recurring billing |
| 4 | Hotel, coaching centre, small fleet, clinic | Good base; each needs integrations or compliance review |
| Later | Manufacturing, construction, real estate, e-commerce, agriculture | Need deeper modules |

Clinic and pharmacy records are health data. Get legal advice before marketing to them, and note the Google Play account issue in `docs/release/02-GOOGLE-PLAY-ELIGIBILITY.md`.

## Dependency corrections

- Education, real estate, agriculture and projects should declare every module they use, or billing should become a hidden shared base.
- Move the credit-limit override from the wholesale pack to sales.
- Move pharmacy and electronics routes out of the retail module.
- Give manufacturing and construction separate number series; both use `WO`.
