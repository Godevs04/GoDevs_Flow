# Open decisions

"Today" is what happens until you decide.

| # | Decision | Recommendation | Today |
|---|---|---|---|
| S1 | Prices, users, branches and stock locations per plan | Publish them in the console | **Prices decided 25 December:** Starter ₹999, Growth ₹1,999 a month; ₹9,990 and ₹19,990 a year. **Limits approved the same day:** 3 and 15 users, 1 and 5 branches, 2 and 10 stock locations; tested exactly at these numbers. A customer keeps the price agreed at the start, also when the plan changes its price. The live catalogue still says ₹2,499 for Growth. A new installation takes its prices from a file, and its plans stay hidden until a super admin publishes them |
| S2 | Storage per plan | A clear amount per plan; storage costs money every month | Unlimited, except 2 GB for bill photos without the Documents module |
| S3 | Should a plan start before its invoice is paid? | — | **Decided 24 December: only after the payment is verified.** Built. The trial of 14 days stays. Bank transfers are confirmed by staff; contracts are started by a super admin |
| S12 | A renewal that is not paid | Keep the grace: closing a paying shop on the day is harsh | Due in 7 days, then 7 days of grace, then suspended |
| S13 | Days of the trial left when someone pays early | Add them to the first period, as a thank-you | Lost: the paid period starts on the day of the confirmation |
| S4 | The trial of Starter has no phone app | Keep. Someone who wants the app tries Growth | As recommended |
| S5 | Which reports are "advanced" | Name them; then they become a feature | All reports of a module come with it |
| S6 | Approve API and webhooks for sale | An outside security check and one pilot customer before the first use | **Decided 25 December: released.** In no published plan yet |
| S7 | Professional: price, limits and publishing | Growth plus payroll, projects, API and webhooks: [what is ready](PROFESSIONAL_AND_ENTERPRISE_READINESS.md) | **Internal price 25 December: ₹3,999 a month, ₹39,990 a year.** **Decided 27 December: goes on sale** with 30 users, 10 branches and 20 stock locations. On live it is not published yet |
| S14 | GST | Register when the turnover or the kind of customers asks for it; ask your accountant | **Decided 25 December: TeamGoDevs is not registered.** No GSTIN, no GST on our own invoices, whatever rate is saved. The seller settings on live still hold the made-up company |
| S8 | Which add-ons first, at what price | More users and more storage | None |
| S9 | Price for use above an allowance | None at launch | Not charged |
| S10 | Prices in other currencies or regions | With the first country after India | Rupees only |
| S11 | Existing Starter customers with the phone app | None exist yet. If any do at launch, tell them first or give an exception with an end date | The migration closes the app for them |
