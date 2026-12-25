# What the free plans cannot do

For the owner and developers. Read on the providers' own pages on 24 December 2026; they can change at any time. "Not stated" means that the provider's page does not answer it.

## In short

- **The narrowest limit is the database: about 13 hours of use a day.** Neon Free gives 100 CU-hours a month. The smallest size uses a quarter of a CU, so that is 400 hours.
- **A used-up allowance stops the service**, mostly until the next month. No data is deleted.
- **None of these plans promises to be available.**

## Limits

| Service | Free allowance a month | When it is used up |
|---|---|---|
| **Vercel** Hobby | [100 GB transfer, 1 million requests](https://vercel.com/docs/plans/hobby), 100 deployments a day | Stops, up to 30 days. The website may be paused and [does not come back by itself](https://vercel.com/docs/limits/fair-use-guidelines) |
| **Render** Free | [750 hours](https://render.com/docs/free), enough for one service all month | Stopped until the next month |
| Render, outgoing data | [5 GB](https://render.com/docs/outbound-bandwidth). Answers to browsers count, and probably our questions to Neon as well | Without a card stopped until the next month. **With a card: 0.15 US dollars for each GB** |
| Render, builds | [500 minutes](https://render.com/docs/build-pipeline) | Without a card no new versions. **With a card: 5 dollars for each 1,000 minutes** |
| **Neon** Free | [100 CU-hours](https://neon.com/docs/introduction/plans) | Database stopped until the next month |
| Neon, storage | 1 GB | Nothing more can be saved. Reading and deleting still work |
| Neon, outgoing data | 5 GB | Database stopped until the next month |
| **Expo** Free | [15 Android and 15 iOS builds](https://docs.expo.dev/billing/plans/), 45 minutes each | No builds until the first of the next month. Never charged |
| **Sentry** Developer | [5,000 errors, one user, 30 days](https://sentry.io/pricing/) | Further errors are not recorded |
| **GitHub Actions**, private repository | [12 US dollars of computing time](https://docs.github.com/en/billing/concepts/product-billing/github-actions), about 2,000 minutes; 500 MB of saved files | Without a card no checks until the next period. **With a card it is charged**, unless a budget stops it |
| **Upstash** Free | [500,000 commands, 250 MB](https://upstash.com/pricing/redis) | Not stated. We do not use it |
| **Sevalla** files | **None.** [0.02 US dollars for each GB and month](https://docs.sevalla.com/billing/pricing). New companies get 20 dollars, which end after one to two months | Charged to the card. The card is required from the start |

**For comparison:** the demo database with 19 businesses has 93 MB. One full run of our checks on GitHub takes about 35 to 40 minutes, so about 50 runs a month.

## Sleeping and starting

| | Render | Neon |
|---|---|---|
| Sleeps after | 15 minutes without a request | 5 minutes, cannot be changed |
| Starts in | [About one minute](https://render.com/docs/free) | [Less than a second](https://neon.com/docs/introduction/scale-to-zero) |
| What the person sees | "The server is starting. After a quiet time this can take about a minute." | Nothing |

- **Render may restart the service at any time**, not only after a sleep. The API finishes what it can. A sale that was sent twice is saved once.
- While somebody uses the API, its timed jobs ask the database something every minute. After ten minutes without a request they rest, and the database falls asleep, also when the API itself is kept awake. They still run once every six hours.
- **An open page that refreshes itself keeps both awake.** Close kitchen screens, open chats and dashboards after testing.

## What does not work on these plans

| Function | Why | Way out |
|---|---|---|
| Mail through the ports 25, 465 and 587 | Blocked by Render | Brevo's API, which uses HTTPS |
| Uploads: photos, documents, exports | Render has no lasting disk, and there is no bucket yet | [Decision about files](ZERO_COST_HOSTING_PLAN.md#decisions-for-the-owner). Until then uploads fail with an error; nothing is half saved |
| Jobs at a fixed time: renewals, hotel day end, messages to other programs | Nobody is awake | They run one minute after the next start, so later |
| Razorpay messages while asleep | They probably arrive too late for the first try | The API asks Razorpay itself about open payments after each start. Test keys only |
| Live updates between screens | Vercel does not state whether it passes them on | Screens also ask regularly, every 15 seconds to 2 minutes |
| Outside monitoring | `/health` and `/readyz` ask the database, and each question keeps it awake for five minutes | Ask only `/healthz`: it says that the API answers, nothing about the database |
| Large exports, many people at once | 0.1 CPU and 512 MB. The API used about 330 MB right after its start on a Mac | Small tests only |
| Shell on the server, one-off jobs | Not part of the plan | Run them from a trusted computer |

## Terms

- **Vercel Hobby:** [personal or non-commercial use only](https://vercel.com/terms). A test version for ourselves is our reading of that; a public trial for shops is not covered.
- **Vercel and GitHub:** on Hobby, [only commits by the owner of the Vercel account are published](https://vercel.com/docs/git/vercel-for-github). Our commits are written by a different GitHub user than the owner of the repository. See [who may deploy](VERCEL_DEPLOYMENT.md#who-may-deploy).
- **Render Free:** ["Do not use them for production applications."](https://render.com/docs/free)
- **Render's free PostgreSQL** is deleted 30 days after it was made, with 14 days of grace. We do not use it.
