# Watching usage and keeping the cost at zero

For the owner. Ten minutes once a week. Nothing is deployed yet, so today only GitHub and Neon have any usage.

## The rule

**Zero means: no payment card and no paid plan.** Without a card, a provider can only stop a service. Nobody enters a card, accepts a trial of a paid plan or raises a limit without the owner's written approval.

| Provider | Can it charge us? | What to do |
|---|---|---|
| Vercel Hobby | No | Do not start a "Pro trial" |
| Render | **Only with a card:** outgoing data and builds | Enter no card |
| Neon Free | No charge described | Do not press "Upgrade" |
| Expo Free | [No](https://docs.expo.dev/billing/plans/) | Nothing |
| Sentry Developer | No charge described | Let a trial run out; do not choose a plan |
| Upstash | [Entering a card changes the plan](https://upstash.com/pricing/redis) | No account needed |
| **GitHub** | **Yes, if the account has a card** | Set a budget of 0 for Actions **with "Stop usage when budget limit is reached"** |
| **Sevalla** | **Yes.** A card is required | Open no account until the owner decides |
| Razorpay | Not for test keys | Test keys only |
| Domain, Apple, Google | Yes, separate from hosting | The owner's own decision |
| AWS | **Yes** | [Before the first server](AWS_STARTUP_CREDITS_MIGRATION.md#cost-protection) |

## Warnings to switch on

| Provider | What exists on the free plan |
|---|---|
| Render | Sends mail [near a limit and above it](https://render.com/docs/free). Check that the account's mail address is read |
| GitHub | Settings → Billing → Budgets and alerts: [mail at 90 and 100 percent](https://docs.github.com/en/billing/how-tos/set-up-budgets) of the included usage. Switch it on |
| Neon | [No warnings on Free](https://neon.com/docs/introduction/plans). **Look by hand** |
| Vercel | No spending control on Hobby. Look by hand |
| Sentry | No spending control on Developer. Look by hand |

## Weekly check

| Where | Look at | Act when |
|---|---|---|
| Neon → project → Usage | CU-hours since the start of the month | **More than 25 a week.** Something keeps the database awake: look for open screens, and for a check that asks `/health` or `/readyz` |
| Neon → Usage | Storage, network transfer | More than 700 MB; more than 3.5 GB |
| Render → Billing | Free hours, outgoing data, build minutes | More than 3.5 GB; more than 350 minutes |
| Vercel → Usage | Transfer, requests | More than 70 percent |
| GitHub → Billing → Actions | Included usage | More than 70 percent before the 20th |
| Expo → Billing | Builds | 10 of 15 |

Neon's figures can be an hour old.

## Using less

- **GitHub:** collect changes and push them together. Each push to `main`, `phase-*` or `launch/*` starts all checks.
- **Neon:** close pages that refresh themselves. Keep the largest size at 0.25 CU; a computer of 1 CU uses the month in 100 hours.
- **Render:** deploy by hand only. `render.yaml` has automatic deployments switched off.
- **Expo:** build on your own computer, or use the simulator, before using a cloud build.
- **Uptime service:** the owner decided on 25 December 2026 to have the API asked every 13 minutes, so that it does not sleep. Only `https://api.godevsflow.com/healthz`, and only this one free service on Render: a whole month takes 744 of the 750 free hours. Other addresses keep the database awake.

## When something has stopped

1. Look at the provider's usage page: is an allowance used up?
2. **Do not upgrade.** The data is still there.
3. Tell the owner: which limit, since when, when it starts again, what the paid plan would cost.
4. For urgent work, use the installation on a developer's computer.

Upgrades that need the owner's approval, and why, are in [when this plan ends](ZERO_COST_HOSTING_PLAN.md#when-this-plan-ends).
