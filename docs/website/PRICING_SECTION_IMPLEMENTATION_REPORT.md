# Plans on the homepage: implementation report

24 December 2026. On the branch `phase-5/sprint-1` at the owner's request. **Not published.** It was refined on the same day, see [the final report](PRICING_PAGE_FINAL_REPORT.md). Server rules, billing and plans in the database were not changed.

## Result

The homepage has a new plan section: four plan cards, a full comparison, the way from one plan to the next, questions, and a closing call to action. Everything it says was checked against the code first.

![Plans on a computer](previews/plans-desktop.jpg)

![Plans on a phone](previews/plans-phone.jpg)

## Who did what

| Part | Work | Result |
|---|---|---|
| Agent A, audit | Read the code for all 13 capabilities and 4 plans | [PLAN_ENTITLEMENT_AUDIT.md](PLAN_ENTITLEMENT_AUDIT.md) |
| Agent B, developer | Built the section in a folder of its own | `apps/web/src/home/pricing/` |
| Agent C, reviewer | Judged the finished page without having built it | [PRICING_UX_REVIEW.md](PRICING_UX_REVIEW.md) |
| Orchestrator | Put it into the page, applied the corrections, wrote the tests, checked | This report |

Agents A and B worked at the same time, in separate files. Agent C came after, because it needed a finished page.

## The page before

One React page (`apps/web/src/home/LandingPage.tsx`) with opening, products, industries, how buying works, prices, reasons, questions and closing. The old price part showed the prices and limits of the plans in the database, among them the drafts ₹999 and ₹2,499. The other sections, the menu and the footer are as before, apart from the corrections below.

## What is new

| File in `home/pricing/` | Holds |
|---|---|
| `content.ts` | **Every word and claim, and two switches** |
| `PricingSection`, `PlanCard`, `PlanAction` | Introduction, four cards, their buttons |
| `PlanComparison`, `EntitlementTable`, `InfoTip` | Table on a computer, one plan at a time on a phone, explanations |
| `UpgradePath`, `PlanFAQ`, `FinalCta` | The way up, questions, closing |
| `catalog.ts`, `parts.tsx` | Which plan can be ordered, shared pieces |

| Switch | Now | Set it to true when |
|---|---|---|
| `PRICES_APPROVED` | false: no price, no limit, no monthly or yearly choice | You have approved prices and limits. The published ones then appear |
| `APP_IN_STORES` | false: "when released" | The phone app can be installed from both stores |

Starter and Growth lead to registration only while they are published. Professional and Enterprise always start with an email.

## Corrections elsewhere on the page

- Products no longer show a price for each module while prices are not approved.
- "Try … free" appears only for modules that a trial contains.
- Purchasing now says that purchase orders come with Growth.
- "HSN summaries" became "HSN codes": the summary is not in Starter.
- "See plans and prices" became "Compare the plans".
- The menu respects the setting for less movement.

## Where your matrix and the product differ

| Your matrix | On the page | Why |
|---|---|---|
| Mobile app in Growth and up | "When released" | It is in no store yet |
| Core ERP: Full | Full, with four rows that say what it adds | Payroll and projects are not in it; the explanation says so |
| Industry pack: 1 | "One kind of shop, in preparation" | No pilots yet, so not advertised as ready |
| Advanced reports, Growth: limited | Standard reports and financial statements | There is no advanced level |
| API and webhooks, Professional: included | Planned | Built, but not approved for sale |
| Webhooks, Enterprise: custom limits | Talk to us | The limit is fixed |
| Portals; AI | Not included or not available yet; planned | Not built |
| Dedicated database, Enterprise: included | Can be discussed | Would be work by hand |
| Custom integrations, Growth: add-on | Not included | No such add-on exists |
| Priority support; SLA | Email support; planned; talk to us | Nothing is defined |

## The review

Applied: the four most important findings, and most of the others. Not applied:

| Finding | Reason |
|---|---|
| Replace "Core ERP" by six rows | Your wording stays; four rows were added below it |
| Rewrite the opening text; restyle the Enterprise card | Outside this task; a matter of taste |
| Hide the way up on phones | You asked for it |
| Send general trial buttons straight to Growth | The form lets people choose, with Growth recommended |

## Tests

| Check | Result |
|---|---|
| Types, style, production build of the web app | Clean |
| Web, parts of screens | 31 passed, 5 of them new: no registration for Professional or Enterprise, or when nothing is published, the server fails or is loading; no price or limit |
| Browser: homepage and public pages | 7 passed, one of them new for phones |
| Widths 1440, 1024, 768, 375 | No sideways scrolling, no errors |
| Contrast | Lowest 4.85 to 1 |
| Keyboard, explanations, 200 % zoom, less movement | Checked by Agent C before the corrections |

Not tested: Safari, Firefox, real phones, real screen readers, real visitors.

## Decisions for you

1. **Register `godevsflow.com`.** Every contact button writes to `hi@godevsflow.com`. The domain is not registered, so nobody can receive that mail, and anyone could buy the name.
2. **Prices and limits.** After signing up, the app itself still shows the prices of published plans. Do not publish a plan with a draft price.
3. **Show Professional now?** It is shown as you asked, marked "coming soon". The auditor advises leaving it out until it has a date.
4. **Rows for AI and portals.** They are marked as planned. Leaving them out would be more careful.
5. **Terms, renewal.** The page says that a subscription continues once its invoice is paid. In fact the next period starts first, with 7 days to pay and 7 days of grace. The text needs your approval.
6. **Trade setups.** The website says "in preparation", but the app already offers them after signing up.
