# Several businesses under one owner: approval (stage C)

31 December 2026. For the owner. Nothing is built.

## In short

**The direction is approved:** divisions of one company, and several companies of one owner. This page asks for the architecture.

- Every business stays as it is, with its own books, stock, numbers, people and plan.
- New layers come above it: person, customer account, business group, legal entity and GST registration.
- Existing customers notice nothing. No data is moved.

## What the audit changes in your phases

**Several companies are the easier case.** Separate GSTINs and separate books already exist for each business. They can be in phase 1 without extra work.

**Divisions of one company need two things earlier than planned:**

1. Divisions with the same GSTIN must not issue the same invoice number.
2. The GST summary must be available for the whole GSTIN, or one division's part could be filed as the full return.

Trade between own companies, settlements and consolidated statements stay in phase 2.

## Decisions

| No. | Question | My recommendation |
|---|---|---|
| 1 | Business stays the tenant, new layers above it? | Yes |
| 2 | The two points above in phase 1? | Yes |
| 3 | One login per person, joined only with password and confirmed address? | Yes |
| 4 | Two-step sign-in required for account owners? | Yes. One password would otherwise open everything |
| 5 | Central dashboard for everybody with two or more businesses, at no extra price? | Yes. They pay for each business |
| 6 | Free trial for each further business? | Yes, 14 days, one trial at a time for each account |
| 7 | Up to 10 businesses for each account at first? | Yes |

## Questions for the accountant

Phase 1 can start without them, except question 1, which is needed before step 4.

1. Divisions with one GSTIN: are separate number series with different prefixes enough?
2. One company with three sets of records: what must the year-end statement put together, and which balances fall away?
3. Goods between two GSTINs of one company: which value and which document?
4. Goods, loans and shared costs between two companies of one owner: how to book each?

## Risks

| Risk | How it is held |
|---|---|
| Sign-in breaks for everybody | Built first, hidden, old way back tested |
| Somebody reaches a foreign business | Group rights open nothing; every request is checked in the business |
| Figures mislead | Fixed meanings, no sums of tax or balance sheets |
| The project grows | Phase 2 needs its own approval |

## Order

First merge requests 21 to 26. Then ten steps in phase 1, each with its own merge request and its own yes. Steps 1, 2 and 6 are the largest. Details: `MULTI_BUSINESS_DESIGN.md`.
