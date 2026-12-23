# Product vision

Status: **draft for product owner approval**, 23 December 2026. No application code has been changed for this specification.

**GoDevsFlow. Run. Manage. Grow.** A TeamGoDevs product. Website `godevsflow.com`, support `hi@godevsflow.com`.

## What it must become

One business management platform that an owner can find, buy, set up and run without anyone from TeamGoDevs doing it for them. Help is always within reach, but never required for ordinary use.

It grows from the working ERP in this repository. It is not a rebuild.

## Principles

1. **Self-service first.** If a routine task needs TeamGoDevs, that is a missing feature.
2. **The books are always right.** No customisation, integration or AI may bypass accounting, tax, stock or tenant rules.
3. **One core, many trades.** An industry experience is configuration plus shared modules, never a separate product.
4. **Web and mobile are one product.** Every feature is designed, built and tested for both ([WEB-MOBILE-PARITY](WEB-MOBILE-PARITY.md)).
5. **Say only what is true.** The website advertises what is built and verified.
6. **Reuse before building.** Extend the engine that exists.

## Who it is for

| Persona | Needs | Main device |
|---|---|---|
| **Owner** of a 1 to 5 branch business | Set up quickly, trust the numbers, see the day from anywhere | Phone, then web |
| **Administrator or manager** | People, permissions, approvals, settings | Web and phone |
| **Cashier or front desk** | Bill fast without losing work | Web counter, phone or tablet |
| **Stock and purchase staff** | Receive, count, move, reorder | Phone with camera, web |
| **Accountant**, in-house or external | Clean books, GST files, export | Web |
| **Employee** | Own leave, payslip, claims | Phone |
| **The business's customer or supplier** | Bills, orders, payments | Browser link |
| **Developer or partner** | Stable API, webhooks | Web |
| **TeamGoDevs support and operations** | Resolve, monitor, bill, without seeing private data unless allowed | Web console |

## The customer journey and where it stands

| Step | Today | Target phase |
|---|---|---|
| 1. Discover | One homepage | P1 |
| 2. Register | Works, email not verified | P1 |
| 3. Select an industry | A label only | P1 |
| 4. Choose a subscription | Trial only, manual payment | P1 |
| 5. Configure the business | Settings page, no guide | P1 |
| 6. Activate modules | One at a time | P1 |
| 7. Import data | Missing | P1 |
| 8. Invite employees | Admin types their password | P1 |
| 9. Customise | Fields, forms, menus, dashboards, workflows on web | P1 basic, P3 studio |
| 10. Connect applications | Missing | P2 and P3 |
| 11. Operate | Works, with confirmed defects | P0 |
| 12. Monitor performance | Dashboard and reports | P2 |
| 13. Upgrade and expand | Works, manual payment | P1 |
| 14. Get help | One email address | P1 |

## Approved direction

Recorded from the product owner's directive and not reopened here:

- India first, with room for other countries. Trial of 14 days on every plan, or buy at once.
- Starter, Growth, Professional, Enterprise. One industry experience in every plan; more as add-ons.
- Starter bills through a hidden accounting engine with simple money screens; full accounting is a paid entitlement.
- Card and UPI activate on confirmed payment; approved bank transfers are checked by hand. Razorpay first, subject to verification.
- Subscription money stays separate from the payments a business takes from its own customers.
- Enterprise starts with a separate deployment and database per customer.
- Keep the modular monolith, PostgreSQL, React, Express and Expo.
- Launch industries: retail and boutiques, small supermarkets, electronics.

## How success will be measured

Proposed measures. Targets marked * need the owner's agreement; nothing is measured today.

| Measure | Target |
|---|---|
| Sign-up to first bill without help | Half of new businesses in their first session* |
| Accounts needing TeamGoDevs before their first paid month | Under 5%* |
| Confirmed money defects open | Zero |
| Features on web missing from mobile without an agreed reason | Zero |
| Support requests answered from help content | Tracked from launch |

## What it will not be

- A set of separate industry products or a code-your-own platform. No arbitrary customer code.
- A certified medical, legal or tax compliance product, unless a specialist has reviewed it.
- A copy of Zoho or Salesforce in its first year. It wins first by being complete, simple and correct for Indian shops.

## Documents

| Document | Contents |
|---|---|
| [PRODUCT-REQUIREMENTS](PRODUCT-REQUIREMENTS.md) | What exists, and feature requirements for P0 and P1 |
| [SELF-SERVICE-ARCHITECTURE](SELF-SERVICE-ARCHITECTURE.md) | The customer control centre |
| [SUBSCRIPTION-AND-ENTITLEMENT-MODEL](SUBSCRIPTION-AND-ENTITLEMENT-MODEL.md) | Plans, limits, billing |
| [CUSTOMIZATION-STUDIO](CUSTOMIZATION-STUDIO.md) | No-code customisation |
| [CUSTOMER-SUPPORT-CENTRE](CUSTOMER-SUPPORT-CENTRE.md) | Help, tickets, chat |
| [INDUSTRY-EXPANSION-ROADMAP](INDUSTRY-EXPANSION-ROADMAP.md) | Industry experiences |
| [INTEGRATION-AND-DEVELOPER-PLATFORM](INTEGRATION-AND-DEVELOPER-PLATFORM.md) | API, webhooks, connectors, portals |
| [AI-AND-INTELLIGENCE-ROADMAP](AI-AND-INTELLIGENCE-ROADMAP.md) | AI and analytics |
| [SECURITY-AND-COMPLIANCE-PLAN](SECURITY-AND-COMPLIANCE-PLAN.md) | Verified defects and fixes |
| [WEBSITE-AND-ONBOARDING-PLAN](WEBSITE-AND-ONBOARDING-PLAN.md) | Public site and first use |
| [TECHNICAL-ARCHITECTURE](TECHNICAL-ARCHITECTURE.md) | How it is built |
| [WEB-MOBILE-PARITY](WEB-MOBILE-PARITY.md) | Keeping both apps in step |
| [IMPLEMENTATION-ROADMAP](IMPLEMENTATION-ROADMAP.md) | Every feature, P0 to P4, in order |
| [ACCEPTANCE-CRITERIA](ACCEPTANCE-CRITERIA.md) | How each phase is accepted |
| [OPEN-DECISIONS](OPEN-DECISIONS.md) | What the owner still needs to decide |
