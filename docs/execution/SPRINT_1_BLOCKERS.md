# Sprint 1: what is waiting

## Outside accounts

Nothing here is set up, unless the table says so.

| Needed | For | Who | State |
|---|---|---|---|
| DNS of `godevsflow.com` | Website, API, email | Owner | Not linked. See the checklist |
| Server for the API | Everything online | Owner | Not chosen |
| Vercel | Website | Owner | Not set up |
| Mailbox and sending service | `hi@godevsflow.com`, notices | Owner | Not set up |
| Razorpay business account | Online payment | Owner | Not opened. The program part is not built |
| Monitoring | Knowing when it is down | Owner | None |
| Backups away from the server | Recovery | Owner | None |
| `MFA_ENCRYPTION_KEY` | Two-step sign-in of staff | Owner, on the server only | To be created at setup, never in Git |
| Apple Developer account | TestFlight, App Store | Owner | Not confirmed |
| Google Play Console | Android release | Owner | Personal account: a closed test with real testers comes first |
| Barcode service | Filling in item details | Owner sends the letter | [Letter to GS1 India](GS1_DATAKART_ENQUIRY.md) ready; nobody was contacted |
| Expo account `teamgodevs` | Test and store builds | Owner | This computer is signed in as `taatom`. Sign in with the right account before the first build |
| Accountant | GST on expenses, advances, trade-ins | Owner | Open. The program claims no credit by itself |

## Checklist: linking the domain

**Do nothing in the DNS until step 1 is done** (owner, 24 December).

1. Sign in at the registrar and confirm that `godevsflow.com` is in your account, with automatic renewal and two-step sign-in.
2. Add the domain and `www` in Vercel. Enter the records Vercel shows.
3. Add an `A` record for `api` with the fixed address of the server.
4. Add the records of the mailbox provider: MX, SPF, DKIM, and DMARC.
5. On the server run Certbot for `api.godevsflow.com`.
6. Set `CORS_ORIGINS` and `APP_PUBLIC_URL` to `https://godevsflow.com`, and `VITE_API_ORIGIN` in Vercel to `https://api.godevsflow.com`.
7. Open the website, sign in, and send a test email in both directions.

Details for each record: [infrastructure](../domain-migration/INFRASTRUCTURE_DEPENDENCIES.md).

## Decisions of the owner

| Decision | Needed before |
|---|---|
| Limits of users, branches and storage. Prices were decided on 25 December: ₹999 and ₹1,999 | Launch |
| Signing out after a quick reload: allow the last key once more for about 10 seconds? Usual, but it loosens a security rule | Comfort |
| Days of the trial left when someone pays early. Today: lost, the paid period starts with the confirmation | Launch |
| Supplier's payments by branch, as for customers. Today: whole business | Pilot with several branches |
| Who may confirm that a look-alike delivery is another one. Today: everyone who receives | Pilot |
| First pilot shops, one or two for each trade: [checklist](PILOT_RECRUITMENT_CHECKLIST.md) | Showing any trade on the website |
| Headline, section for the phone app, plan comparison | Changing the page |

Decided on 24 December: official domain `godevsflow.com`, app identifier `com.godevsflow.app`, plans start after a verified payment, enquiry to GS1 India without commitment.

All of them, with recommendations: [plans](../saas-packaging/OPEN_DECISIONS.md), [phone](../mobile-development/OPEN_DECISIONS.md), [domain](../domain-migration/OPEN_DECISIONS.md), [website](../website-content/CONTENT_GAPS.md).
