# Several businesses under one owner: architecture audit (stage A)

31 December 2026, for the owner and developers. Based on `main` at `711ae12`. No code was changed.

## 1. Result

**Today one tenant is one business.** The table `organizations` holds one business with its trade, GSTIN, books, stock, people, settings and subscription. There is nothing above it.

This is a good base. A boutique, a pharmacy and a restaurant can already be three separate businesses with nothing shared. What is missing is the layer above: one login, one overview, one place for billing.

So the design should **add layers above the business and leave the business as it is**. Putting several businesses inside one tenant would mean a new filter in 278 tables and in every query. One forgotten filter would then mix the books of two companies.

## 2. What exists

| Area | Today | For several businesses |
|---|---|---|
| Separation | PostgreSQL shows only rows of the business named in the transaction. 278 tables carry the business ID. Without a business, nothing is visible | Keep unchanged |
| Links between tables | Foreign keys include the business ID, so a bill cannot point to another business's customer | Keep unchanged |
| Exceptions to the separation | 57 calls in the server code, each with a written reason | Add as few as possible |
| People | One row in `users` per person **and business**, each with its own password | The same address may already exist in several businesses |
| Sign-in | If address and password fit several businesses, the app asks which one | Works only with the same password everywhere. No switching after sign-in |
| Session | Belongs to one person row and one business | Must belong to the person |
| Trade and modules | Per business | Already right |
| Branches and stock places | Per business | Already right |
| GSTIN | On the business, and on a branch if it differs | Already right |
| Books, year end, statements | Per business, can be filtered by branch | Already right |
| Subscription, limits, add-ons, invoices from TeamGoDevs | One subscription per business. The price is copied, so later price changes do not touch customers | Needs a common view |
| Audit log | Per business, can only be added to | Needs one for group actions |
| Web and phone memory | Emptied when the person or the business changes. Bill drafts are stored per business and branch | Good base for switching |

### Document numbers

- Internal IDs are unique everywhere. No document number is used as a key.
- Counters are kept per business, and are safe when two people bill at the same moment.
- `BTQ-INV-{SEQ}` with 6 digits gives `BTQ-INV-000001`. The present rules accept it, with 14 of 16 allowed characters. The same is true for `PHM-` and `RST-`.
- **Only invoices and credit notes can be configured.** More than 40 other series, such as purchase orders and quotations, have a fixed form. They are separate per business, but their prefix cannot be chosen.

## 3. What stands in the way

| No. | Finding | Why it matters |
|---|---|---|
| L1 | No object above the business | No overview, no common billing |
| L2 | A person is several accounts with several passwords | No switching, and each address must be handled several times |
| L3 | An address alone proves nothing | An administrator can create a user with anybody's address and choose the first password. Joining accounts by address alone would let a stranger into other businesses |
| L4 | One browser holds one session | If one tab changes the business, a tab that is still open must not go on in the other business. Today the website notices this and stops the request; switching needs a proper solution |
| L5 | Two businesses can have the same GSTIN without the app noticing | Each has its own counter, so both could issue `INV/26-27/00001` under one GSTIN. Numbers must be unique per GSTIN and year |
| L6 | TeamGoDevs bills each business by itself | An owner with three businesses gets three invoices and pays three times |
| L7 | A stock transfer inside one business does not look at the GSTINs of the two branches | Between two registrations this can need an invoice. It exists today, independent of this project. No business on live has two GSTINs |
| L8 | The feature list has a planned "Additional industry: a second kind of business in the same account" | That would mix two trades in one set of books. This design replaces it |
| L9 | A legal company exists only as text fields on the business | The app cannot know that two businesses are one company, with one PAN and one GST return |
| L10 | With prices that include GST, gross sales and discounts are stored with GST. The dashboard also shows sales with GST | Businesses with different price settings cannot be compared directly |

**Helpful for reports:** all trades make their bills through the same code, and every business has the same standard accounts.

L7 and the rule behind L5 should be confirmed by the accountant.

## 4. Customers on live

Read on 31 December 2026 in a session that the database held to read-only. Counts only.

The figures are in the owner's private copy. What matters for the design:

- No address is used in more than one business.
- Every business has exactly one subscription, and there are no add-ons or exceptions.
- Some businesses have two or three branches. None has more than one GSTIN.

**Nothing has to be moved.** Every business can stay as it is and join an account with other businesses later, when its owner wants that.

## 5. Risks

| Risk | Weight | Answer in the design |
|---|---|---|
| A person reaches a business they were not given | Very high | Access always needs an own, active user row in that business. The account or group alone opens nothing |
| Accounts joined for the wrong person | Very high | Joining needs proof for both accounts, never only the address |
| A bill is saved in the wrong business | High | Each tab and each phone session names its business. The server checks it on every request |
| Combined figures mislead | High | No sums over different currencies, no combined GST return, and clear labels |
| One stolen password opens all businesses | High | Two-step sign-in for people with several businesses |
| Subscriptions change by accident | High | Phase 1 does not touch plans, prices or invoices |
| Slow overview with many businesses | Medium | A limit on the number, and figures loaded per business |
| An older phone app meets the new server | Medium | Old requests keep their meaning |
