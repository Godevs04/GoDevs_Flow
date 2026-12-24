# Pricing page: review of the design

24 December 2026. Three independent reviewers worked at the same time on the page as committed in `1096a92`. None of them changed it. This file covers design, conversion, layout and accessibility. The check of the claims is in [PRICING_ENTITLEMENT_DISCREPANCIES.md](PRICING_ENTITLEMENT_DISCREPANCIES.md).

## The design as it was

**The design is sound and stays.** It needed clearer words and more precision, not a new layout.

Good:
- The four cards look different at a glance, and their prices, buttons and lists line up.
- Growth stands out without an invented "most popular".
- Professional is clearly not for sale.
- Every sign in the table is also said in words.
- No sideways scrolling and no cut-off text at 15 window sizes, from 320 to 1920 px.

Weak:
- The cards did not help a shop owner choose between Starter and Growth.
- Some rows looked half included when they were not.
- One state had three names.
- The way from plan to plan repeated the feature lists.

## Clarity and conversion

| # | Finding | Done |
|---|---|---|
| 1 | The cards do not say who should take which plan | Yes. Each names the need |
| 2 | "Advanced reports" and "Priority support" look partly included in Starter and Growth | Yes. The rows are now "Reports" and "Support"; the advanced and priority versions stand under Professional as planned |
| 3 | Purchases and purchase orders are easy to confuse | Yes. Starter names purchases, and purchase orders have an explanation |
| 4 | "Free" is said twice around the button, and nothing says when the price is seen | Yes |
| 5 | Professional has the same full ticks as plans on sale | Yes. Its ticks are only outlined |
| 6 | The Growth column is too faint | Yes. A fine line on both sides and on top |
| 7 | "By agreement", "Talk to us" and "Can be discussed" mean the same | Yes. "By agreement" everywhere |
| 8 | "Core ERP", "Basic" and "Full" need a shorter explanation | Yes |
| 9 | The way from plan to plan repeats the table | Yes. It now says what each plan is worth and when it fits |
| 10 | Nothing says that Growth can be tried during a Starter trial | Yes, below the table. Your sentence at the top stays |
| 11 | The introduction is general | No. It is your text |
| 12 | "Not available yet" for AI sounds like a promise for Starter and Growth | Yes. "Not included" |

## Layout and accessibility

| # | Finding | Done |
|---|---|---|
| 1 | Tabbing backwards, the chosen button can be hidden behind the page header. **The only clear failure of WCAG 2.2 AA** | Yes, with a test |
| 2 | On phones the sign for "Limited" is not explained | Yes, one line |
| 3 | If the server does not answer, Starter and Growth stay empty | Yes, with a test. After about 11 seconds an email button appears |
| 4 | In high contrast mode the chosen plan tab looks like the others | Yes |
| 5 | Tabbing into the comparison on a phone hides its first lines | Yes |
| 6 | With text at 200 %, words run out of the table | Yes. 65 places became 1 on a tablet; none on phones |
| 7 | Some small targets on touch screens | Yes. All measured ones are at least 44 px |
| 8 | Screen readers read some row names twice | No. Harmless, and a change would cost more than it gives |

Right from the start: keyboard use of the plan tabs, the explanations, table structure, headings, questions, contrast (lowest text 4.85 to 1), and less movement.

## Not tested

Safari, Firefox, real phones and real screen readers. What a shop owner thinks is the judgement of the reviewers; no customer was asked.
