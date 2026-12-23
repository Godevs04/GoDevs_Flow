# 11 · Reviewer accounts

**Status:** the script works on a test database. The accounts do not exist on a public server yet, because there is none.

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
