# 11 · Reviewer accounts

**Status:** made on the live server on 25 December 2026, 08:31. All five accounts sign in. **Still open: the trial ends on 8 January 2027.**

No plan is on sale yet, so the public sign-up would refuse. The business was made with the code that sets up businesses for TeamGoDevs, on the Growth plan; the rest went through the normal API. Before it, the database was saved to `~/GoDevsFlow-backups/neondb-2026-12-25T02-53-51-329Z` (08:23 to 08:27). It was restored into a local database and every table matched.

## Create them

Run once, against the server that reviewers will use:

```bash
REVIEW_API=https://<api>/api/v1 REVIEW_EMAIL_DOMAIN=<a domain you own> node scripts/reviewer-setup.mjs
```

It registers **GoDevsFlow Review Demo** through the normal API, with two branches (Main Branch, Secondary Branch), sample products, customers, bills and a purchase order waiting for approval.

| Role | Can reach |
|---|---|
| Owner | Everything |
| Branch Manager | Main Branch operations |
| Cashier | Billing at Main Branch |
| Inventory Manager | Stock in both branches |
| Employee | Own claims, reviews and documents |

Sign-in security is not weakened for these accounts.

## Keep them working

The business starts on a 14-day trial. Before submitting, an operator opens it in the platform console, sets the subscription to **Active**, and sets an end date at least a year ahead. Apple does not accept a demo account that expires.

If a reviewer deletes the Employee account, add it again as the Owner under Users.

## Hand over the passwords

1. The script writes them to `.data/reviewer-accounts.json`. Git ignores that folder and only your user can read the file. Passwords are never printed.
2. Move them to TeamGoDevs' password manager, then delete the file.
3. Enter them in App Store Connect and Play Console. Never send them by email or chat, or add them to this repository.
4. Change them after each review.
