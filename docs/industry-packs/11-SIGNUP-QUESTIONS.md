# Sign-up questions for every trade, and changing them later (31 December 2026)

No database migration. No change to plans, prices, subscriptions or existing businesses. Not on the live website until this branch is merged.

## Who is asked what

A question is asked only where its answer changes something, at most four, each with an answer already chosen.

| Trades | Questions |
|---|---|
| Retail, boutique | You sell to\*, alterations or stitching, shops, stock is kept |
| Dairy and packaged foods | You sell to\*, show as expiring soon (7 to 90 days before), shops, stock is kept |
| Footwear | You sell to, sizes are in, shops, stock is kept (as before) |
| Supermarket, pharmacy, electronics | You sell to\*, shops, stock is kept |
| Wholesale, restaurant, manufacturing, automobile, construction, agriculture, online shop, other | Branches, stock is kept |
| Clinic, salon, hotel, education, logistics, real estate, services | Branches |

\* Only when the chosen plan has dealer functions. The Growth plan on the live website has none today, so apart from Footwear these trades do
not see the question there yet. It appears by itself once a plan includes them. Nothing is promised that a plan lacks.

A plan with one branch, or one stock location, does not ask about more of them.

**Left out on purpose:** the number of doctors, chairs or rooms. The screens for clinics, salons and hotels are not on sale yet, so the answer
would set up nothing. Add these questions together with those screens.

## What each answer does

| Answer | At sign-up | Changed later |
|---|---|---|
| Customers and dealers | Dealer functions are switched on | On or off. Off waits until open sales orders are finished |
| Alterations: no | The Alterations screens stay off | On or off. Off waits until open jobs are delivered. Old jobs return with it |
| Show as expiring soon | Sets the days on Batches & expiry | Any time |
| Sizes are in | Sets the usual size system | Any time |
| More than one shop or branch | "Add your other shops" is among the first steps | Fixed once there are two; they are managed under Branches |
| Also in a stock room | A second stock location, "Stock room" | Can be added, never answered away: its stock and records stay |

## Where to change them

- Website: Settings, "About your shop" (or "About your business"). Sizes and expiry days stay in "Returns, dates and sizes" below it.
- Phone app: Profile, "About your business". Needs the next app build.
- Who: people who may set up the business. Switching modules and adding a stock location also need those rights.
- Each change is written to the audit log with the old and the new answer. Several changes are saved together or not at all.

![Sign-up on a phone](../user-guide/screenshots/signup-questions-phone.png)
![Settings](../user-guide/screenshots/settings-about-your-shop.png)

The pictures come from a test computer whose Growth plan includes dealer functions.

## Tests, 31 December 2026

| Tests | Result |
|---|---|
| Server, all | 880 passed, 3 skipped; 12 are new |
| Phone app, website, shared code | 248, 118 and 127 passed; 3, 3 and 5 are new |
| Browser | 24 passed, 1 skipped; 2 are new, on computer and phone width |

Not tested: a real phone.
