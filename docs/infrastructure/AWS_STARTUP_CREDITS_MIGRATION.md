# AWS with startup credits

For the owner and developers. Read on AWS's pages on 24 and 25 December 2026. Monthly costs are in the [AWS plan](AWS_MIGRATION_PLAN.md#cost-considerations). **Nothing was applied for, and no account was opened.**

## In short

- **Credits are not the same as free.** They need an AWS account on a paid plan. What they do not cover, and what comes after them, costs money.
- **Only the API moves first.** Database, files and website stay where they are and are looked at one by one.
- Applying needs a working website or a public profile of the company, and the owner's details.

## Applying

| Topic | What AWS says |
|---|---|
| Without an investor | [Activate Founders](https://aws.amazon.com/startups/credits): 1,000 US dollars, for selected companies up to 5,000 |
| With an accelerator or investor who is an Activate Provider | Activate Portfolio: up to 200,000, with their Org ID |
| Who can apply | [Founded within 10 years, up to Series A, self-funded is fine](https://startups.aws.com/faq), with a working website or public profile |
| Account | [The free account plan is not eligible](https://startups.aws.com/faq). It has to be a paid one |
| Answer | About 5 to 10 business days |
| End | Every credit has an end date, shown in the billing console. It cannot be extended. AWS writes 60 and 30 days before |

**Not covered:** buying domains, most of the AWS Marketplace, support that is not eligible, and payments in advance such as Savings Plans. [Credits are for our own use](https://aws.amazon.com/activate/terms/) and cannot be passed on to customers. **Please read the terms before applying.**

**Owner's preparation**

1. Company name, founding date, short description, a mail address of the company.
2. A public page. The test website on Vercel is not a good one for this; a company profile may do until the domain is bought.
3. An AWS account in the company's name, with two-step sign-in for the root user. **Opening it on a paid plan needs your approval, because it can cost money.**

**The normal free offer for new accounts** is separate: [100 dollars at once and up to 100 more](https://aws.amazon.com/free/). On the free plan the account closes after 6 months or when the credit is used, and startup credits cannot be added to it.

## Cost protection

Before the first server:

1. A budget in AWS Budgets that counts the use **before** credits, with mails at 50, 80 and 100 percent.
2. Credit balance and end date in the owner's calendar, two months ahead.
3. A written figure for one month **without** credits. If the business cannot pay that, do not move.
4. Only the services listed below. No Marketplace, no support plan, no reservations.
5. AWS does not stop by itself when credits are used up. Its pages do not state exactly what happens then, so expect a bill.

## What moves, and what does not

| Part | At first | Decide later by |
|---|---|---|
| **API** | **Moves** to one EC2 server | |
| Database (Neon) | Stays | Its cost and limits, and whether data must be in India. Credits do not pay for Neon |
| Files | Stay in their bucket | Transfer cost, copies with a second provider |
| Redis | Still none | [The second API instance](UPSTASH_REDIS_DECISION.md) |
| Website | Stays on Vercel | **Vercel's terms, at the first customer.** Our Nginx image can serve the same files from the EC2 server |
| Phone app | No change | It only knows the address of the API |

**Neon's free plan is not enough for a business in use day and night:** the 100 CU-hours are used up after about 16 days. A paid plan, or a database on AWS, has to be decided **before** the move.

## Dependencies

| Needed | Why |
|---|---|
| The domain `godevsflow.com` | The address must stay the same when the API moves. Without it, website and phone app have to be rebuilt |
| `MFA_ENCRYPTION_KEY` and both token secrets from Render | Without the first, staff cannot sign in and customers' webhook secrets are unreadable |
| A named person for updates and faults | Render does this today |
| The region: Singapore with Neon, Mumbai only together with a database there | Each click asks the database several times |

The technical steps, from the server to going back, are in the [AWS plan](AWS_MIGRATION_PLAN.md).

## Is the software ready for it?

Yes, as far as it can be tested without AWS. The API is one ordinary container with settings from outside, and the database is ordinary PostgreSQL. Only `render.yaml` and `apps/web/vercel.json` belong to a provider. The checks on GitHub build the same container, start it with a database and Redis, and restore a backup.

## Approvals needed

1. Applying in the company's name.
2. Opening a paid AWS account, with a card.
3. Region, and with it the place of the data.
4. The monthly figure after the credits.
5. The day of the move.
