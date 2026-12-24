# Pricing page: final report

24 December 2026. The first version is commit `1096a92`; the refinements below follow it on the branch `phase-5/sprint-1`. The owner approved merging the branch into `main`. **Nothing is published.** Prices, billing, plan rules and the server were not changed.

## Result

The design is the same. The words are more exact, a shop owner can see sooner which plan fits, and one fault in signing up is corrected.

![Plans on a computer](previews/plans-desktop.jpg)

![Plans on a phone](previews/plans-phone.jpg)

## Reports of the three reviewers

| Reviewer | Main result | Report |
|---|---|---|
| Claims | The server enforces the differences between the plans, and Professional cannot be bought. 20 points, 2 of them before going live | [Discrepancies](PRICING_ENTITLEMENT_DISCREPANCIES.md) |
| Design and conversion | Keep the design, sharpen the words. 12 points, 11 taken | [Review](PRICING_PAGE_REVIEW.md) |
| Layout and accessibility | Sound at every width, one clear failure. 8 points, 7 taken | [Review](PRICING_PAGE_REVIEW.md) |

## What was changed

**Claims that could mislead**
- "GST billing, returns and quotations" could be read as filing GST returns. Now "GST billing, quotations and sales returns".
- A module that is only switched off is still charged at renewal. The page now says so, and how to stop it.
- A plan renews by itself until it is cancelled, and records cannot be opened afterwards. Both are now said.
- Changing to Growth during the trial is free and immediate. The page described only the paid case.
- Custom integrations for Professional: "Not included" instead of "Planned", because nobody plans them.
- The GST summary by HSN code is now named as part of Accounts, which Starter does not have.

**Signing up**
- If the list of plans did not load on the registration page, a visitor who chose Starter got a Growth trial without a word. The chosen plan is now sent.

**Clarity and accessibility:** see the two tables in [the review](PRICING_PAGE_REVIEW.md).

Changed files: `apps/web/src/home/pricing/`, a few lines in `LandingPage.tsx`, `auth-pages.tsx` and `styles.css`, and `tests/e2e/landing.spec.ts`. No new packages.

## Where the page differs from your brief

| Your brief | Page | Reason |
|---|---|---|
| Rows "Advanced reports" and "Priority support" | "Reports" and "Support" | Otherwise Starter and Growth seem to have a part of them |
| Custom integrations in Professional: selected | Not included | Not built and not planned |

## Buttons and trial

| Button | Leads to |
|---|---|
| Starter, Growth | Registration with that plan chosen |
| Professional | An email. There is no way to buy it, on the page or on the server |
| Enterprise | An email with the subject "Enterprise enquiry" |

The 14 days come from the published plan. The registration form asks for no card.

## Tests

| Check | Result |
|---|---|
| Types, style, production build of the web app | Clean |
| Web, parts of screens | 31 passed |
| Browser: homepage, registration, public pages | 10 passed. 3 are new and failed on the page as it was before |
| 320, 375, 768, 1024, 1440 px | No sideways scrolling, nothing cut off, no errors |

Not tested: Safari, Firefox, real phones, real screen readers.

## Still planned, not available

Phone app in the stores, industry packs, advanced reports, advanced automation, customer and supplier portals, AI, priority support. The public API and webhooks are built, but not approved for sale.

## Decisions for you

1. **Domain.** `godevsflow.com` was not registered when it was looked up on 24 December. Until it is and the mailbox works, all email buttons lead nowhere.
2. **Prices and limits.** Approve them before Starter and Growth are published. The app shows them to every trial user, even while the homepage does not.
3. **Accounts, staff records and documents for Starter.** The app would sell them as add-ons once those modules are published; the page says "Not included". Which should it be?
4. **Priority support for Professional.** The page says "Planned". Your own plan table says "No".
5. **Industry packs.** Keep them unpublished until the pilots are done. The app does not check this by itself.
6. **Four sentences outside this section**, left alone because you asked for no other changes. The proposed wording is in [the discrepancies](PRICING_ENTITLEMENT_DISCREPANCIES.md), numbers 16, 17, 19 and 20. The most important are the first paragraph of the homepage, which sounds as if Starter could switch on accounts, and the sentence on renewal in the terms.
