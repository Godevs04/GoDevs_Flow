# Security: own review, and what somebody outside should test

**This is our own review of the code, made on 27 December 2026. It is not an independent audit.** Nothing was tested against the live system.

## Result

- No critical and no high finding. No way was found for one business to reach the data of another.
- Three medium and two low findings. All five are fixed, and each has a test that fails with the old code and passes with the new one (`apps/api/test/pack-review.test.ts`).

| # | Level | What could happen | Now |
|---|---|---|---|
| 1 | Medium | A return for an order, sent with a made-up repeat key, could show credit notes of other branches of the same business | Only credit notes of this order's own bills are looked at |
| 2 | Medium | Somebody who may not approve credit could raise the dealer's limit instead | With Professional, limit and days can only be changed by who approves credit. It is written to the log |
| 3 | Medium | A person of one branch could release a recalled batch that lies at another | Refused. Releasing needs access to every branch that holds it |
| 4 | Low | The answer to a delivery contained cost prices for people who may not see them | Left out |
| 5 | Low | A price list could be removed without the approval that a change needs | Removal needs the same right |

Findings 1 and 5, and the order part of 4, were never on live. Finding 2 is about the new approval. **Live today:** the answer when a quotation becomes a bill contains the cost price, for a sales person who may not see it. The screens do not show it.

## What was looked at

| Area | Result |
|---|---|
| One business and another | Every new table has row security and the business in its keys. Ids from outside are looked up inside the business |
| Branches | Orders, back orders, kept goods, transfers, expiry lists and reports follow the person's branches |
| Rights and plans | The server refuses, not only the screen. Growth cannot reach dealer functions by a direct call. Nobody can give rights they do not have |
| Sign-in and sessions | Checked at every request; repeated use of an old session is noticed; two steps are required for TeamGoDevs staff. **Shop users have no second step** |
| Database queries | No query is built from text a user typed |
| Files | Type and content are checked, no SVG, at most 10 MB, random names, links that end after 12 to 24 hours |
| Payments | The signature of Razorpay is checked, each payment is asked back from Razorpay, and it counts once |
| Outgoing webhooks | Only https, no private addresses, signed |
| Secrets | None found in the code, the website or the phone app |
| Log of changes | New functions are written to it, except a person's own choice of expiry notices |

**Not looked at:** the settings on live, behaviour under heavy load, older modules outside these areas, and the history of the code for old secrets.

## For somebody outside

I recommend an independent test before the public API gets its first customer and before the business grows much. It costs money, so it is your decision.

| | Proposal |
|---|---|
| What | The API and the website, signed in and not signed in; the phone app; the public API and webhooks |
| Where | A copy with demo data on a server of its own. **Not live** |
| Accounts | Two businesses, each with an owner, a person of one branch, a sales person and a cashier; one Starter, one Growth, one Professional |
| Questions | Can one business reach another? Can a branch or a role go beyond its rights? Can a plan be bypassed? Can a payment message be faked? Can a file do harm? |
| Not allowed | Overloading, tricking people, testing Render, Vercel, Neon, Razorpay or Brevo themselves |
| Result | A report with level, proof and repair, and a second check after the repair |

A test against live needs your written yes, an agreed scope and a time.
